import frappe
import pytz
import requests
import base64
from frappe import _
from frappe.utils import now_datetime,add_to_date, get_datetime

SETTINGS = "Teams Integration Settings"
GRAPH = "https://graph.microsoft.com/v1.0"
CACHE_KEY = "teams_graph_token"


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
def get_access_token(force_refresh=False):
    if not force_refresh:
        cached = frappe.cache().get_value(CACHE_KEY)
        if cached:
            return cached

    s = frappe.get_single(SETTINGS)
    r = requests.post(
        f"https://login.microsoftonline.com/{s.tenant_id}/oauth2/v2.0/token",
        data={
            "client_id": s.client_id,
            "client_secret": s.get_password("client_secret_value"),
            "scope": "https://graph.microsoft.com/.default",
            "grant_type": "client_credentials",
        },
        timeout=30,
    )
    if not r.ok:
        frappe.log_error(r.text, "Teams token failed")
        frappe.throw(_("Could not get Microsoft token. Check Teams Integration Settings."))

    data = r.json()
    frappe.cache().set_value(
        CACHE_KEY, data["access_token"],
        expires_in_sec=int(data["expires_in"]) - 300,
    )
    return data["access_token"]

def _call(method, url, **kwargs):
    """Graph call. 401 vandhaa pudhu token-oda oru thadava retry."""
    def send(token):
        return requests.request(
            method, url,
            headers={"Authorization": f"Bearer {token}"},
            timeout=30, **kwargs,
        )

    r = send(get_access_token())
    if r.status_code == 401:
        r = send(get_access_token(force_refresh=True))
    return r


# def get_organizer():
#     user ="HR Teceze"
#     # user = frappe.session.user
#     email ="erp.next@teceze.com"
#     # email = frappe.db.get_value("User", user, "email"
#     return email
def get_default_outgoing_email():
    email = frappe.db.get_value(
        "Email Account",
        {"default_outgoing": 1, "enable_outgoing": 1},
        "email_id",
    )
    if not email:
        frappe.throw(_("Please set a Default Outgoing Email Account."))
    return email

def _to_utc(dt, tz_name=None):
    tz_name = (tz_name
               or frappe.db.get_value("User", frappe.session.user, "time_zone")
               or frappe.db.get_single_value("System Settings", "time_zone")
               or "Asia/Kolkata")
    tz = pytz.timezone(tz_name)
    return tz.localize(get_datetime(dt)).astimezone(pytz.utc).strftime("%Y-%m-%dT%H:%M:%S")


def _attendees(attendees):
    return [
        {"emailAddress": {"address": a["email"], "name": a.get("name") or a["email"]},
         "type": "required"}
        for a in attendees
    ]


def create_teams_meeting(subject, start, end, attendees, organizer, body="", timezone=None,reminder_minutes=None,attachment=None):
    payload = {
        "subject": subject,
        "body": {"contentType": "HTML", "content": body},
        "start": {"dateTime": _to_utc(start, timezone), "timeZone": "UTC"},
        "end": {"dateTime": _to_utc(end, timezone), "timeZone": "UTC"},
        "attendees": _attendees(attendees),
        "isOnlineMeeting": True,
        "onlineMeetingProvider": "teamsForBusiness",
        "showAs": "busy",
        "reminderMinutesBeforeStart": reminder_minutes,
        "attendees": [] if attachment else _attendees(attendees),
    }
    r = _call("POST", f"{GRAPH}/users/{organizer}/events", json=payload)
    if not r.ok:
        frappe.log_error(r.text, "Teams create event failed")
        frappe.throw(_("Could not create the Teams meeting."))

    res = r.json()
    online = res.get("onlineMeeting") or {}
    join_url = online.get("joinUrl")

    if not join_url:
        # remove the event we just created, otherwise it stays in the calendar
        _call("DELETE", f"{GRAPH}/users/{organizer}/events/{res['id']}")
        frappe.log_error(frappe.as_json(res), "Teams event created without join URL")
        frappe.throw(_("Teams meeting link could not be generated. Check the organizer's Teams license."))

    if attachment:
        url = f"{GRAPH}/users/{organizer}/events/{res['id']}"
        file_name, content = attachment
        r = _call("POST", f"{url}/attachments", json={
            "@odata.type": "#microsoft.graph.fileAttachment",
            "name": file_name,
            "contentBytes": base64.b64encode(content).decode(),
        })
        if r.ok:
            r = _call("PATCH", url, json={"attendees": _attendees(attendees)})
        if not r.ok:
            frappe.log_error(r.text, "Teams resume attach failed")
            _call("DELETE", url)
            frappe.throw(_("Could not attach the resume to the meeting."))

    return res["id"], join_url


def update_teams_meeting(event_id, organizer, subject=None, start=None, end=None,
                         attendees=None, timezone=None,reminder_minutes=None):
    payload = {}
    if subject:
        payload["subject"] = subject
    if start:
        payload["start"] = {"dateTime": _to_utc(start, timezone), "timeZone": "UTC"}
    if end:
        payload["end"] = {"dateTime": _to_utc(end, timezone), "timeZone": "UTC"}
    if attendees is not None:
        payload["attendees"] = _attendees(attendees)
    if reminder_minutes is not None:
        payload["isReminderOn"] = True
        payload["reminderMinutesBeforeStart"] = reminder_minutes

    r = _call("PATCH", f"{GRAPH}/users/{organizer}/events/{event_id}", json=payload)
    if not r.ok:
        frappe.log_error(r.text, "Teams update event failed")
        frappe.throw(_("Could not update the Teams meeting."))


def cancel_teams_meeting(event_id, organizer):
    r = _call("DELETE", f"{GRAPH}/users/{organizer}/events/{event_id}")
    # 204 = deleted, 404 = already deleted
    if r.status_code not in (204, 404):
        frappe.log_error(r.text, "Teams cancel event failed")
        frappe.throw(_("Could not cancel the Teams meeting."))