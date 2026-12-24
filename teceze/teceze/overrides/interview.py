import re
import frappe
from frappe import _
from frappe.model.workflow import apply_workflow
from frappe.utils import getdate, today, get_time, now_datetime, get_datetime
from teceze.teceze.overrides.teams import (
    create_teams_meeting, update_teams_meeting,
    cancel_teams_meeting, get_default_outgoing_email,
)

LOG_INTERVIEW = "Log an Interview"
RESCHEDULED = "Interview Rescheduled"
SCHEDULED = "Interview Scheduled"
CANCELLED = "Interview Cancelled"

REMINDER_MINUTES = {
    "At time of event": 0,
    "5 Minutes Before": 5,
    "10 Minutes Before": 10,
    "15 Minutes Before": 15,
    "30 Minutes Before": 30,
    "1 Hour Before": 60,
    "2 Hours Before": 120,
    "1 Day Before": 1440,
}

# Interview workflow_state (lowercase) -> Job Applicant status (level prefix add aagum)
INTERVIEW_STATE_MAP = {
    "interview scheduled": "Interview Scheduled",
    "scheduled": "Interview Scheduled",
    "interview rescheduled": "Interview Rescheduled",
    "rescheduled": "Interview Rescheduled",
    "interview selected": "Interview Selected",
    "selected": "Interview Selected",
}

# Interview workflow_state (lowercase) -> Job Applicant status (level prefix vendaam)
DIRECT_MAP = {
    "rejected": "Rejected",
    "on hold": "On Hold",
    "all round cleared": "Shortlist",
}


def _reminder_minutes(doc):
    return REMINDER_MINUTES.get(doc.get("custom_reminder"), 15)


def is_log_interview(doc):
    value = doc.get("custom_interview_detail")
    return str(value).strip().lower() == LOG_INTERVIEW.lower()


# ---------------- Job Applicant status sync ----------------
def get_resume(doc):
    file_url = doc.get("custom_resume") or frappe.db.get_value(
        "Job Applicant", doc.job_applicant, "resume_attachment")
    if not file_url:
        return None

    file = frappe.get_doc("File", {"file_url": file_url})
    if "frappe_s3_attachment" in file_url or file_url.startswith("http"):
        from frappe_s3_attachment.controller import S3Operations
        content = S3Operations().read_file_from_s3(file.content_hash)["Body"].read()
    else:
        content = file.get_content()
        if isinstance(content, str):
            content = content.encode()

    if len(content) >= 3 * 1024 * 1024:
        frappe.throw(_("Resume must be smaller than 3 MB."))
    return file.file_name, content

def _skip(doc, reason):
    frappe.log_error(
        title="Interview status sync skipped",
        message=f"{doc.name}: {reason} (workflow_state={doc.get('workflow_state')!r})",
    )


def update_job_applicant_status(doc, method=None):
    if not doc.job_applicant or doc.docstatus == 2:
        return

    state = (doc.get("workflow_state") or "").strip().lower()
    if not state:
        return _skip(doc, "workflow_state is empty")

    if state in DIRECT_MAP:
        new_status = DIRECT_MAP[state]
    elif state in INTERVIEW_STATE_MAP:
        new_status = f"L{get_level(doc)} {INTERVIEW_STATE_MAP[state]}"
    else:
        return  # e.g. Interview Cancelled: applicant status maaradhu

    meta = frappe.get_meta("Job Applicant")
    options = [o.strip() for o in (meta.get_field("status").options or "").split("\n")]
    if new_status not in options:
        return _skip(doc, f"{new_status!r} not in Job Applicant status options")

    if frappe.db.get_value("Job Applicant", doc.job_applicant, "status") == new_status:
        return

    values = {"status": new_status}
    if meta.has_field("workflow_state"):
        values["workflow_state"] = new_status

    frappe.db.set_value("Job Applicant", doc.job_applicant, values)
    frappe.get_doc("Job Applicant", doc.job_applicant).add_comment("Workflow", new_status)

    frappe.publish_realtime(
        "doc_update",
        {"doctype": "Job Applicant", "name": doc.job_applicant},
        doctype="Job Applicant",
        docname=doc.job_applicant,
    )


def get_level(doc):
    text = (doc.get("custom_interview_level")
            or doc.get("interview_round")
            or doc.get("interview_type") or "")
    match = re.search(r"(\d)", text)
    if match:
        return int(match.group(1))

    # no number in the name (e.g. "HR Screening"): level = order of interviews
    filters = {
        "job_applicant": doc.job_applicant,
        "docstatus": ["<", 2],
        "name": ["!=", doc.name or ""],
    }
    if doc.creation:
        filters["creation"] = ["<", doc.creation]
    return frappe.db.count("Interview", filters) + 1


# ---------------- Validations ----------------

def validate_interview(doc, method=None):
    # new interview la workflow state empty na default Scheduled
    if doc.is_new() and not doc.get("workflow_state") and not is_log_interview(doc):
        doc.workflow_state = SCHEDULED

    validate_reschedule(doc, method)

    # LOG AN INTERVIEW: historical interview validations
    if is_log_interview(doc):
        if doc.scheduled_on and getdate(doc.scheduled_on) > getdate(today()):
            frappe.throw("Interview Date cannot be a future date.")

        if doc.from_time and doc.to_time:
            if get_time(doc.from_time) >= get_time(doc.to_time):
                frappe.throw("To Time must be later than From Time.")
        return

    # VIDEO / IN PERSON validations
    interviewer_field = None
    interviewer_rows = []

    for field in doc.meta.fields:
        if field.fieldtype == "Table" and field.options:
            child_meta = frappe.get_meta(field.options)
            if child_meta.has_field("interviewer"):
                interviewer_field = field
                interviewer_rows = doc.get(field.fieldname) or []
                break

    if not interviewer_field:
        frappe.throw("Interviewer table or interviewer field was not found.")

    selected_interviewers = [
        row.interviewer for row in interviewer_rows if row.interviewer
    ]

    if len(selected_interviewers) != len(set(selected_interviewers)):
        frappe.throw("The same interviewer cannot be added more than once.")

    # Check whether schedule or interviewer details changed
    previous_doc = doc.get_doc_before_save()
    schedule_changed = doc.is_new()

    if previous_doc:
        schedule_changed = any(
            doc.get(fieldname) != previous_doc.get(fieldname)
            for fieldname in ["scheduled_on", "from_time", "to_time"]
        )

        old_interviewers = sorted(
            row.interviewer
            for row in (previous_doc.get(interviewer_field.fieldname) or [])
            if row.interviewer
        )

        if old_interviewers != sorted(selected_interviewers):
            schedule_changed = True

    # status-only updates ku validation venaam
    if not schedule_changed:
        return
    for user in selected_interviewers:
        if "Interviewer" not in frappe.get_roles(user):
            frappe.throw(_("{0} does not have the Interviewer role.").format(user))

    if doc.scheduled_on and getdate(doc.scheduled_on) < getdate(today()):
        frappe.throw("Scheduled On cannot be a past date.")

    if doc.from_time and doc.to_time:
        if get_time(doc.to_time) <= get_time(doc.from_time):
            frappe.throw("To Time must be later than From Time.")

    if doc.from_time and doc.scheduled_on:
        if getdate(doc.scheduled_on) == getdate(today()):
            if get_time(doc.from_time) <= now_datetime().time():
                frappe.throw("From Time must be later than the current time.")

    # Overlapping interviews for the same interviewer
    if doc.scheduled_on and doc.from_time and doc.to_time and selected_interviewers:
        busy = frappe.db.sql(
            """
            SELECT ii.interviewer
            FROM `tabInterview` i
            INNER JOIN `tabInterview Detail` ii ON ii.parent = i.name
            WHERE ii.interviewer IN %(users)s
                AND i.scheduled_on = %(date)s
                AND i.name != %(name)s
                AND i.docstatus < 2
                AND IFNULL(i.workflow_state, '') != %(cancelled)s
                AND i.from_time < %(to_time)s
                AND i.to_time > %(from_time)s
                LIMIT 1
            """,
            {
                "users": tuple(selected_interviewers),
                "date": doc.scheduled_on,
                "name": doc.name or "",
                "cancelled": CANCELLED,
                "to_time": doc.to_time,
                "from_time": doc.from_time,
            },
        )
        if busy:
            frappe.throw(
                _("Interviewer {0} already has an interview during this time slot.").format(busy[0][0])
            )


# ---------------- Create interview ----------------

@frappe.whitelist()
def create_interview(applicant, action, data):
    if isinstance(data, str):
        data = frappe.parse_json(data)

    app = frappe.get_doc("Job Applicant", applicant)

    if not frappe.has_permission("Job Applicant", "write", doc=app):
        frappe.throw(_("Not permitted to update this Job Applicant."))

    interview = frappe.new_doc("Interview")
    interview.job_applicant = app.name
    interview.interview_type = data.get("interview_type")
    interview.custom_interview_detail = data.get("custom_interview_detail")
    interview.scheduled_on = data.get("scheduled_on")
    interview.from_time = data.get("from_time")
    interview.to_time = data.get("to_time")

    # copied from the applicant
    interview.designation = app.designation
    interview.custom_department = app.custom_department
    interview.resume_link = app.resume_link
    interview.custom_resume = app.resume_attachment
    interview.custom_cover_letter = app.cover_letter
    interview.custom_work_type = app.custom_work_type
    interview.custom_project = app.custom_project
    interview.custom_client = app.custom_client
    interview.custom_end_client = app.custom_end_client

    for user in data.get("interviewers", []):
        interview.append("interview_details", {"interviewer": user})

    if not is_log_interview(interview):
        interview.workflow_state = SCHEDULED

    interview.insert()      # ONE time mattum

    return interview.name


# ---------------- Microsoft Teams ----------------

def _is_video_interview(doc):
    return doc.custom_interview_detail == "Video Interview" and not is_log_interview(doc)


def _teams_attendees(doc, organizer):
    attendees = [
        {"email": row.interviewer}
        for row in (doc.get("interview_details") or [])
        if row.interviewer and row.interviewer != organizer
    ]
    if doc.job_applicant:
        email, name = frappe.db.get_value(
            "Job Applicant", doc.job_applicant, ["email_id", "applicant_name"]
        )
        if email:
            attendees.append({"email": email, "name": name})
    return attendees


def _teams_times(doc):
    start = get_datetime(f"{doc.scheduled_on} {doc.from_time}")
    end = get_datetime(f"{doc.scheduled_on} {doc.to_time}")
    return start, end

def get_invite_content(doc):
    name = frappe.db.get_value("Job Applicant", doc.job_applicant, "applicant_name") or ""
    position = doc.designation or doc.interview_type or ""
    date = getdate(doc.scheduled_on).strftime("%d/%m/%Y")
    time = get_time(doc.from_time).strftime("%I.%M %p")
    sender = frappe.utils.get_fullname(frappe.session.user)
    esc = frappe.utils.escape_html

    subject = f"L{get_level(doc)} Discussion_{name}_{position}"
    body = f"""
        <p>Hi {esc(name)},</p>
        <p>Greetings from TECEZE!</p>
        <p>We are pleased to invite you for an interview for the
        <b>{esc(position)}</b> position. Kindly find the details below:</p>
        <p><b>Date:</b> {date}</p>
        <p><b>Time:</b> {time}</p>
        <p>Request you to join a few minutes early and ensure good network connectivity.</p>
        <p>Please confirm your availability.</p>
        <p>Regards,<br>{esc(sender)}</p>
    """
    return subject, body


def create_teams_for_interview(doc, method=None):
    if not _is_video_interview(doc) or doc.get("custom_teams_event_id"):
        return
    interviewers = [r.interviewer for r in (doc.get("interview_details") or []) if r.interviewer]
    if not interviewers:
        frappe.throw(_("Add at least one interviewer."))

    organizer = get_default_outgoing_email()
    start, end = _teams_times(doc)
    subject, body = get_invite_content(doc)
    resume = get_resume(doc)

    event_id, join_url = create_teams_meeting(
        subject=subject,
        start=start, end=end,
        attendees=_teams_attendees(doc, organizer),
        organizer=organizer,
        body= body,
        reminder_minutes=_reminder_minutes(doc),
        attachment=resume,
    )
    try:
        doc.db_set({
            "custom_teams_event_id": event_id,
            "custom_meeting_link": join_url,
            "custom_teams_organizer": organizer,
        })
    except Exception:
        cancel_teams_meeting(event_id, organizer)
        raise
    if resume:
        file_name, content = resume
        frappe.sendmail(
            recipients=interviewers,
            subject=f"Resume: {subject}",
            message=(
                f"<p>Please find the candidate's resume attached for the interview "
                f"on {getdate(doc.scheduled_on).strftime('%d/%m/%Y')} at "
                f"{get_time(doc.from_time).strftime('%I:%M %p')}.</p>"
            ),
            attachments=[{"fname": file_name, "fcontent": content}],
        )


def update_teams_for_interview(doc, method=None):
    previous = doc.get_doc_before_save()
    if not previous:
        return

    old_state = previous.get("workflow_state")
    new_state = doc.get("workflow_state")
    if old_state == new_state:
        return

    # Cancel
    if new_state == CANCELLED:
        if doc.get("custom_teams_event_id") and not doc.get("custom_teams_cancelled"):
            cancel_teams_meeting(doc.custom_teams_event_id, doc.custom_teams_organizer)
            doc.db_set("custom_teams_cancelled", 1)
        return

    # Complete Reschedule or Unhold: update Teams meeting
    if (
        old_state in (RESCHEDULED, "On Hold")
        and new_state == SCHEDULED
    ):
        if doc.get("custom_teams_event_id") and not doc.get("custom_teams_cancelled"):
            start, end = _teams_times(doc)
            update_teams_meeting(
                doc.custom_teams_event_id,
                doc.custom_teams_organizer,
                start=start,
                end=end,
                attendees=_teams_attendees(doc, doc.custom_teams_organizer),
                reminder_minutes=_reminder_minutes(doc),
            )


# ---------------- Reschedule ----------------

def validate_reschedule(doc, method=None):
    if is_log_interview(doc) or doc.is_new():
        return

    previous = doc.get_doc_before_save()
    if not previous:
        return

    old_state = previous.get("workflow_state")
    new_state = doc.get("workflow_state")

    # Reschedule click: time maathanum-nu force panna vendaam
    if new_state == RESCHEDULED and old_state != RESCHEDULED:
        return

    # Complete Reschedule: time change aachaa nu check
    if old_state == RESCHEDULED and new_state == SCHEDULED:
        original = _original_schedule(doc)
        if not original:
            return
        changed = (
            str(getdate(doc.scheduled_on)) != str(original["scheduled_on"])
            or str(get_time(doc.from_time)) != str(original["from_time"])
            or str(get_time(doc.to_time)) != str(original["to_time"])
        )
        if not changed:
            frappe.throw(_("Please change Scheduled On, From Time or To Time before completing the reschedule."))


def _original_schedule(doc):
    """Reschedule click pannumbodhu irundha schedule-a Version history la irundhu edukkum."""
    versions = frappe.get_all(
        "Version",
        filters={"ref_doctype": "Interview", "docname": doc.name},
        fields=["data"],
        order_by="creation desc",
        limit=100,
    )
    schedule = {
        "scheduled_on": doc.scheduled_on,
        "from_time": doc.from_time,
        "to_time": doc.to_time,
    }
    for v in versions:
        data = frappe.parse_json(v.data or "{}")
        for field, old, new in data.get("changed", []):
            if field in schedule:
                schedule[field] = old
        if any(c[0] == "workflow_state" and c[2] == RESCHEDULED
               for c in data.get("changed", [])):
            break
    return {
        "scheduled_on": getdate(schedule["scheduled_on"]),
        "from_time": get_time(schedule["from_time"]),
        "to_time": get_time(schedule["to_time"]),
    }


@frappe.whitelist()
def reschedule_interview(interview, scheduled_on, from_time, to_time,custom_reminder=None,custom_reason_for_reschedule=None):
    doc = frappe.get_doc("Interview", interview)
    doc.check_permission("write")

    if doc.docstatus == 2:
        frappe.throw(_("Cancelled interview cannot be rescheduled."))
    if is_log_interview(doc):
        frappe.throw(_("A logged interview cannot be rescheduled."))
    if doc.workflow_state != SCHEDULED:
        frappe.throw(_("Only a scheduled interview can be rescheduled."))

    old = (str(getdate(doc.scheduled_on)), str(get_time(doc.from_time)), str(get_time(doc.to_time)))
    new = (str(getdate(scheduled_on)), str(get_time(from_time)), str(get_time(to_time)))
    if old == new:
        frappe.throw(_("Please change Scheduled On, From Time or To Time."))

    doc.scheduled_on = scheduled_on
    doc.from_time = from_time
    doc.to_time = to_time
    

    doc.custom_reminder = custom_reminder
    doc.custom_reason_for_reschedule = custom_reason_for_reschedule
    doc.workflow_state = RESCHEDULED   # same save = same Version entry

    doc.save()

    if _is_video_interview(doc) and doc.get("custom_teams_event_id"):
        start, end = _teams_times(doc)
        update_teams_meeting(
            doc.custom_teams_event_id,
            doc.custom_teams_organizer,
            start=start,
            end=end,
            attendees=_teams_attendees(doc, doc.custom_teams_organizer),
            reminder_minutes=_reminder_minutes(doc),
        )

    return doc.name


def cancel_teams_on_delete(doc, method=None):
    if doc.get("custom_teams_event_id") and not doc.get("custom_teams_cancelled"):
        cancel_teams_meeting(doc.custom_teams_event_id, doc.custom_teams_organizer)



@frappe.whitelist()
def cancel_interview(interview, custom_reason_for_cancelled):
    doc = frappe.get_doc("Interview", interview)

    doc.check_permission("write")

    if not custom_reason_for_cancelled or not custom_reason_for_cancelled.strip():
        frappe.throw(_("Please enter the cancellation reason."))

    if doc.docstatus == 2 or doc.workflow_state == CANCELLED:
        frappe.throw(_("This interview is already cancelled."))

    if is_log_interview(doc):
        frappe.throw(_("A logged interview cannot be cancelled."))

    doc.custom_reason_for_cancelled = custom_reason_for_cancelled.strip()

    apply_workflow(doc, "Cancel Interview")

    return {
        "status": "success",
        "message": _("Interview cancelled successfully."),
        "interview": doc.name
    }
@frappe.whitelist()
@frappe.validate_and_sanitize_search_inputs
def get_interviewers(doctype, txt, searchfield, start, page_len, filters):
    frappe.has_permission("Interview", "read", throw=True)
    return frappe.db.sql(
        """
        SELECT u.name, u.full_name
        FROM `tabUser` u
        WHERE u.enabled = 1
            AND (u.name LIKE %(txt)s OR u.full_name LIKE %(txt)s)
            AND EXISTS (
                SELECT 1 FROM `tabHas Role` r
                WHERE r.parent = u.name
                    AND r.parenttype = 'User'
                    AND r.role = 'Interviewer'
            )
        ORDER BY u.full_name
        LIMIT %(start)s, %(page_len)s
        """,
        {"txt": f"%{txt}%", "start": start, "page_len": page_len},
    )

