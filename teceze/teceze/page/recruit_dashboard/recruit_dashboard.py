import frappe
from frappe.utils import flt


def _add_range(cond, params, column, value, key):
    """value = [from_date, to_date] coming from the filter inputs."""
    if value and len(value) == 2 and value[0] and value[1]:
        cond.append(f"{column} between %({key}_from)s and %({key}_to)s")
        params[f"{key}_from"], params[f"{key}_to"] = value


@frappe.whitelist()
def get_job_stats(filters=None):
    frappe.has_permission("Job Opening", "read", throw=True)
    f = frappe.parse_json(filters or "{}")
    cond, p = ["1=1"], {}
    _add_range(cond, p, "date(creation)", f.get("created"), "c")
    _add_range(cond, p, "closed_on", f.get("closed"), "cl")
    _add_range(cond, p, "custom_target_date", f.get("target"), "t")

    r = frappe.db.sql(f"""
        select
            count(*)                                              as jobs_created,
            sum(status = 'Filled')                                as closed_jobs,
            sum(ifnull(custom_number_of_positions, 0))            as total_demands,
            sum(ifnull(custom_number_of_closed_positions, 0))     as closed_demands,
            sum(status = 'In Progress')                           as in_progress,
            sum(status = 'Cancelled')                             as cancelled,
            sum(trim(status) = 'On Hold')                         as on_hold,
            sum(status = 'In Progress' and custom_target_date < curdate()) as overdue,
            avg(case when status = 'In Progress'
                     then datediff(curdate(), creation) end)      as avg_ip_tat,
            avg(case when status = 'Filled' and closed_on is not null
                     then datediff(closed_on, creation) end)      as avg_closed_tat
        from `tabJob Opening`
        where {" and ".join(cond)}
    """, p, as_dict=True)[0]

    for k in r:
        r[k] = flt(r[k], 2)
    r["fulfilment"] = flt(r.closed_demands * 100 / r.total_demands, 2) if r.total_demands else 0
    return r


APPLICANT_GROUPS = {
    "shortlisted": ["Shortlist", "Shortlisted"],
    "hired": ["Offer Accepted", "Joined", "Accepted"],
    "hold": ["BGV On Hold", "Hold"],
    "rejected": ["Rejected", "Offer Rejected", "BGV Failed"],
    "no_show": ["No Show"],
}


@frappe.whitelist()
def get_application_stats(filters=None):
    frappe.has_permission("Job Applicant", "read", throw=True)
    f = frappe.parse_json(filters or "{}")
    cond, p = ["1=1"], {}
    _add_range(cond, p, "date(creation)", f.get("created"), "c")
    _add_range(cond, p, "date(modified)", f.get("status_time"), "s")
    if f.get("owner"):
        cond.append("owner = %(owner)s")
        p["owner"] = f.get("owner")
    if f.get("job_opening"):
        cond.append("job_title = %(job_opening)s")
        p["job_opening"] = f.get("job_opening")
    rows = frappe.db.sql(f"""
        select trim(status) as status, count(*) as n
        from `tabJob Applicant`
        where {" and ".join(cond)}
        group by trim(status)
    """, p, as_dict=True)

    counts = {r.status: r.n for r in rows}
    out = {"total": sum(counts.values())}
    grouped = 0
    for key, statuses in APPLICANT_GROUPS.items():
        out[key] = sum(counts.get(s, 0) for s in statuses)
        grouped += out[key]
    out["in_progress"] = out["total"] - grouped   # everything else (Open, Associated, L1–L5, Offer stages, BGV…)

    # interviewed = distinct applicants (matching the same filters) with at least one non-cancelled Interview
    out["interviewed"] = frappe.db.sql(f"""
        select count(distinct job_applicant)
        from `tabInterview`
        where status != 'Cancelled'
          and job_applicant in (
              select name from `tabJob Applicant`
              where {" and ".join(cond)}
          )
    """, p)[0][0] or 0
    return out


@frappe.whitelist()
def get_application_owners():
    frappe.has_permission("Job Applicant", "read", throw=True)
    return frappe.db.sql_list("select distinct owner from `tabJob Applicant` order by owner")