"""
Client Hierarchy - backend API

Design overview
---------------
GroupKey              immutable value object identifying one ranking group
                      (company, region, service vertical, qualification).
LeadRankRepository    ALL SQL lives here (row locking, bulk update).
compute_new_order()   pure function (no I/O) -> trivially unit-testable.
LeadReorderService    validation + business rules + orchestration.
whitelisted functions thin controllers (input cleaning, error handling).

Reorder strategy
----------------
The client sends a *relative* move ("put LEAD before/after TARGET") together
with the group it believes it is in. The server NEVER trusts that group:

  1. It locks every member of the group (SELECT ... FOR UPDATE, ordered by
     name -> consistent lock order -> no deadlocks between two users).
  2. Both leads must be members of exactly that group, otherwise the request
     is rejected (cross Qualification / Service Vertical / Company / Region
     moves are impossible by construction, and Decision Maker / Influencer
     style separation is simply "different qualification = different group").
  3. It computes the new order, renumbers 1..N, and writes ONLY the rows whose
     number actually changed using one CASE ... WHEN UPDATE per 500 rows.
  4. Frappe runs whitelisted POST requests inside one DB transaction, so any
     exception rolls everything back -> rankings can never be half-saved.

Complexity (N = size of ONE group, L = leads returned by the hierarchy API)
  reorder_leads       O(N log N) time (one sort), O(N) memory,
                      3 queries + ceil(changed / 500) UPDATE statements
  get_hierarchy_data  O(L log L) time, O(L) memory (unchanged strategy)

Assumptions (change the constants below if needed)
--------------------------------------------------
* A ranking group is Company + Region + Service Vertical + Qualification.
  Remove COMPANY_FIELD / REGION_FIELD from the SQL in
  LeadRankRepository.GROUP_WHERE to rank per Vertical + Qualification only.
* A Lead must belong to exactly one Service Vertical to be ranked, because
  there is a single custom_hierarchy_number field on the Lead.
"""

from dataclasses import dataclass
from typing import Dict, Iterable, List, Optional

import frappe
from frappe import _
from frappe.utils import now_datetime


# ============================================================
# CONFIGURATION
# ============================================================

LEAD_DOCTYPE = "Lead"

CHILD_DOCTYPE = "Service Vertical Items"
CHILD_PARENTFIELD = "custom_service_vertical"
CHILD_VERTICAL_FIELD = "service_vertical_items"

RANK_FIELD = "custom_hierarchy_number"
COMPANY_FIELD = "custom_client_company"
REGION_FIELD = "custom_region_name"
QUALIFICATION_FIELD = "custom_lead_qualification"

VALID_POSITIONS = ("before", "after")

# Keeps SQL IN clauses manageable for large datasets.
BATCH_SIZE = 500

# Safety net against absurd groups / abuse.
MAX_GROUP_SIZE = 5000

LEAD_FIELDS = [
    "name",
    "lead_name",
    "first_name",
    "last_name",
    "job_title",
    "custom_client_company",
    "custom_region_name",
    "custom_lead_qualification",
    "custom_lead_stage",
    "custom_hierarchy_number",
    "lead_owner",
    "mobile_no",
    "email_id"
]


# ============================================================
# COMMON HELPERS
# ============================================================

def _chunks(items, size=BATCH_SIZE):
    """Split a collection into manageable batches."""

    items = list(items)

    for start in range(0, len(items), size):
        yield items[start:start + size]


def _clean_filter(value, field_name):
    """Validate and normalize incoming filter values."""

    if value is None:
        return None

    if not isinstance(value, str):
        frappe.throw(
            _("Invalid value provided for {0}.").format(field_name)
        )

    value = value.strip()

    if len(value) > 140:
        frappe.throw(
            _("Filter value for {0} is too long.").format(field_name)
        )

    return value or None


def _clean_text(value, label, required=True):
    """Strict string cleaner used by the reorder endpoint ('' when empty)."""

    if value is None:
        value = ""

    if not isinstance(value, str):
        frappe.throw(_("Invalid value provided for {0}.").format(label))

    value = value.strip()

    if len(value) > 140:
        frappe.throw(_("Value for {0} is too long.").format(label))

    if required and not value:
        frappe.throw(_("{0} is required.").format(label))

    return value


def _to_rank(value) -> Optional[int]:
    """Normalise a stored rank. NULL, 0, negative or garbage -> None."""

    try:
        rank = int(value)
    except (TypeError, ValueError):
        return None

    return rank if rank > 0 else None


def rank_sort_key(rank, lead_name, name):
    """
    Single source of truth for ordering leads inside a group.

    Ranked leads first (ascending), unranked leads last, deterministic
    tie-breakers. The hierarchy API and the reorder service both use it,
    so what the user sees is exactly what the server reorders.
    """

    rank = _to_rank(rank)

    return (
        0 if rank is not None else 1,
        rank or 0,
        (lead_name or "").lower(),
        name,
    )


def compute_new_order(order: List[str], lead: str, target: str, position: str) -> List[str]:
    """
    Pure function: return `order` with `lead` moved before/after `target`.

    >>> compute_new_order(["A", "B", "C", "D"], "D", "A", "before")
    ['D', 'A', 'B', 'C']
    >>> compute_new_order(["A", "B", "C", "D"], "A", "C", "after")
    ['B', 'C', 'A', 'D']
    >>> compute_new_order(["A", "B", "C", "D"], "B", "C", "before")
    ['A', 'B', 'C', 'D']
    """

    if lead == target:
        raise ValueError("lead and target must differ")

    if position not in VALID_POSITIONS:
        raise ValueError("invalid position")

    remaining = [name for name in order if name != lead]
    index = remaining.index(target)  # ValueError when target is missing

    remaining.insert(index if position == "before" else index + 1, lead)

    return remaining


# ============================================================
# DOMAIN OBJECTS
# ============================================================

@dataclass(frozen=True)
class GroupKey:
    """Identifies exactly one ranking group."""

    company: str
    region: str
    service_vertical: str
    qualification: str


# ============================================================
# REPOSITORY (all SQL)
# ============================================================

class LeadRankRepository:

    LEAD_TABLE = f"`tab{LEAD_DOCTYPE}`"
    CHILD_TABLE = f"`tab{CHILD_DOCTYPE}`"

    # Table / column names are module constants (never user input);
    # every VALUE is passed as a bound parameter.
    GROUP_WHERE = f"""
        COALESCE(l.`{COMPANY_FIELD}`, '') = %(company)s
        AND COALESCE(l.`{REGION_FIELD}`, '') = %(region)s
        AND COALESCE(l.`{QUALIFICATION_FIELD}`, '') = %(qualification)s
        AND EXISTS (
            SELECT 1 FROM {CHILD_TABLE} sv
            WHERE sv.parent = l.name
              AND sv.parenttype = '{LEAD_DOCTYPE}'
              AND sv.parentfield = %(parentfield)s
              AND sv.`{CHILD_VERTICAL_FIELD}` = %(vertical)s
        )
    """

    def lock_group_members(self, key: GroupKey) -> List[Dict]:
        """
        Lock and return every Lead of the group.

        Ordered by primary key so concurrent reorders always acquire row
        locks in the same sequence (no deadlocks). Raw SQL on purpose:
        the whole group must be locked, including rows the current user
        may not be able to see, otherwise rankings could be corrupted.
        """

        return frappe.db.sql(
            f"""
            SELECT l.name,
                   l.lead_name,
                   l.`{RANK_FIELD}` AS hierarchy_rank
            FROM {self.LEAD_TABLE} l
            WHERE {self.GROUP_WHERE}
            ORDER BY l.name
            FOR UPDATE
            """,
            {
                "company": key.company,
                "region": key.region,
                "qualification": key.qualification,
                "vertical": key.service_vertical,
                "parentfield": CHILD_PARENTFIELD,
            },
            as_dict=True,
        )

    def find_multi_vertical_leads(self, names: Iterable[str]) -> List[str]:
        """Leads that belong to more than one Service Vertical."""

        found = []

        for batch in _chunks(names):
            rows = frappe.db.sql(
                f"""
                SELECT parent
                FROM {self.CHILD_TABLE}
                WHERE parenttype = %s
                  AND parentfield = %s
                  AND parent IN %s
                GROUP BY parent
                HAVING COUNT(DISTINCT `{CHILD_VERTICAL_FIELD}`) > 1
                """,
                (LEAD_DOCTYPE, CHILD_PARENTFIELD, tuple(batch)),
            )
            found.extend(row[0] for row in rows)

        return found

    def bulk_update_ranks(self, changes: Dict[str, int]) -> None:
        """
        One UPDATE ... CASE per batch instead of one UPDATE per lead.
        Only the rank column (and audit columns) are written - Service
        Vertical and Qualification are never touched.
        """

        if not changes:
            return

        now = now_datetime()
        user = frappe.session.user

        for batch in _chunks(list(changes)):
            when_sql = " ".join(["WHEN %s THEN %s"] * len(batch))
            in_sql = ", ".join(["%s"] * len(batch))

            params = []
            for name in batch:
                params.extend([name, int(changes[name])])

            frappe.db.sql(
                f"""
                UPDATE {self.LEAD_TABLE}
                SET `{RANK_FIELD}` = CASE `name` {when_sql} END,
                    `modified` = %s,
                    `modified_by` = %s
                WHERE `name` IN ({in_sql})
                """,
                params + [now, user] + batch,
            )

        for name in changes:
            frappe.clear_document_cache(LEAD_DOCTYPE, name)


# ============================================================
# SERVICE (business rules)
# ============================================================

class LeadReorderService:

    def __init__(self, repository: Optional[LeadRankRepository] = None):
        self.repo = repository or LeadRankRepository()

    def move(self, lead: str, target: str, position: str, key: GroupKey) -> Dict:
        self._validate_request(lead, target, position, key)
        self._check_permissions(lead, target)

        members = self.repo.lock_group_members(key)

        if len(members) > MAX_GROUP_SIZE:
            frappe.throw(_("This ranking group is too large to reorder."))

        by_name = {row.name: row for row in members}

        for name in (lead, target):
            if name not in by_name:
                frappe.throw(
                    _("Lead {0} does not belong to the selected Company, Region, "
                      "Service Vertical and Qualification. Leads can only be "
                      "reordered inside their own group.").format(name)
                )

        self._ensure_single_vertical(by_name)

        ordered = sorted(
            members,
            key=lambda r: rank_sort_key(r.hierarchy_rank, r.lead_name, r.name),
        )
        current_order = [row.name for row in ordered]

        try:
            new_order = compute_new_order(current_order, lead, target, position)
        except ValueError:
            frappe.throw(_("Invalid reorder request."))

        # Only rows whose number really changes are written.
        changes = {
            name: index
            for index, name in enumerate(new_order, start=1)
            if _to_rank(by_name[name].hierarchy_rank) != index
        }

        self.repo.bulk_update_ranks(changes)

        return {
            "updated": changes,        # {lead: new number} - changed rows only
            "order": new_order,        # authoritative order of the whole group
            "total": len(new_order),
        }

    # -- validation helpers ------------------------------------------------

    @staticmethod
    def _validate_request(lead, target, position, key: GroupKey):
        if position not in VALID_POSITIONS:
            frappe.throw(_("Position must be 'before' or 'after'."))

        if lead == target:
            frappe.throw(_("A lead cannot be moved relative to itself."))

        if not key.service_vertical:
            frappe.throw(_("Leads without a Service Vertical cannot be ranked."))

        if not key.qualification:
            frappe.throw(_("Leads without a Qualification cannot be ranked."))

    @staticmethod
    def _check_permissions(lead, target):
        frappe.has_permission(LEAD_DOCTYPE, "write", throw=True)
        frappe.has_permission(LEAD_DOCTYPE, "write", doc=lead, throw=True)
        frappe.has_permission(LEAD_DOCTYPE, "read", doc=target, throw=True)

    def _ensure_single_vertical(self, by_name: Dict[str, Dict]):
        offenders = self.repo.find_multi_vertical_leads(by_name.keys())

        if offenders:
            frappe.throw(
                _("A lead must belong to exactly one Service Vertical to be "
                  "ranked. Please fix: {0}").format(", ".join(sorted(offenders)[:5]))
            )


# ============================================================
# LEAD DATA HELPERS (hierarchy read model)
# ============================================================

def _get_service_rows(parent_names, service_vertical=None):
    """
    Fetch service vertical child records in batches.

    Only call this with parent names already obtained
    from permission-checked Lead records.
    """

    service_map = {}

    if not parent_names:
        return service_map

    for batch in _chunks(parent_names):

        filters = {
            "parent": ["in", batch],
            "parenttype": "Lead",
            "parentfield": CHILD_PARENTFIELD
        }

        if service_vertical:
            filters["service_vertical_items"] = service_vertical

        rows = frappe.get_all(
            CHILD_DOCTYPE,
            filters=filters,
            fields=[
                "parent",
                "service_vertical_items",
                "idx"
            ],
            order_by="parent asc, idx asc",
            limit_page_length=0
        )

        for row in rows:

            parent = row.parent
            vertical = row.service_vertical_items

            if not vertical:
                continue

            if parent not in service_map:
                service_map[parent] = []

            # Prevent duplicate service verticals.
            if vertical not in service_map[parent]:
                service_map[parent].append(vertical)

    return service_map


def _get_visible_leads(filters=None, fields=None):
    """
    Always use frappe.get_list so standard Lead permissions
    and user-level restrictions are respected.
    """

    return frappe.get_list(
        "Lead",
        filters=filters or {},
        fields=fields or ["name"],
        limit_page_length=0
    )


def _build_lead_data(lead, service_map):
    """Convert a Lead record into hierarchy response data."""

    lead_data = {
        key: value
        for key, value in lead.items()
    }

    verticals = []

    for vertical in service_map.get(lead.name, []):

        if vertical not in verticals:
            verticals.append(vertical)

    if not verticals:
        verticals = ["Unassigned"]

    first_name = lead.get("first_name") or ""
    last_name = lead.get("last_name") or ""

    full_name = " ".join(
        part for part in [first_name, last_name] if part
    )

    lead_data["service_verticals"] = verticals

    lead_data["display_name"] = (
        lead.get("lead_name")
        or full_name
        or lead.name
    )

    lead_data["client_company"] = (
        lead.get("custom_client_company")
        or "Unassigned Company"
    )

    lead_data["region"] = (
        lead.get("custom_region_name")
        or "Unassigned Region"
    )

    lead_data["qualification"] = (
        lead.get("custom_lead_qualification")
        or "Unclassified"
    )

    lead_data[RANK_FIELD] = _to_rank(lead.get(RANK_FIELD))

    return lead_data


# ============================================================
# FILTER OPTIONS
# ============================================================

@frappe.whitelist()
def get_filter_options():

    try:

        # Only retrieve Lead records visible to the current user.
        leads = _get_visible_leads(
            fields=[
                "name",
                "custom_client_company",
                "custom_region_name"
            ]
        )

        companies = set()
        regions = set()

        lead_names = []

        for lead in leads:

            lead_names.append(lead.name)

            if lead.custom_client_company:
                companies.add(lead.custom_client_company)

            if lead.custom_region_name:
                regions.add(lead.custom_region_name)

        # Fetch service verticals only for visible Lead records.
        service_map = _get_service_rows(lead_names)

        services = set()

        for verticals in service_map.values():

            for vertical in verticals:
                services.add(vertical)

        return {
            "companies": sorted(companies, key=str.lower),
            "regions": sorted(regions, key=str.lower),
            "service_verticals": sorted(services, key=str.lower)
        }

    except Exception:

        frappe.log_error(
            message=frappe.get_traceback(),
            title="Client Hierarchy - Filter Options Error"
        )

        frappe.throw(
            _("Unable to load hierarchy filter options. "
              "Please check the Error Log.")
        )


# ============================================================
# MAIN CLIENT HIERARCHY API
# ============================================================

@frappe.whitelist()
def get_hierarchy_data(
    company=None,
    region=None,
    service_vertical=None
):

    try:

        # ----------------------------------------------------
        # 1. VALIDATE FILTERS
        # ----------------------------------------------------

        company = _clean_filter(company, "Company")
        region = _clean_filter(region, "Region")
        service_vertical = _clean_filter(
            service_vertical,
            "Service Vertical"
        )

        # Require at least one filter.
        if not any([company, region, service_vertical]):

            return {
                "leads": [],
                "total": 0,
                "requires_filter": True
            }

        # ----------------------------------------------------
        # 2. PREPARE LEAD FILTERS
        # ----------------------------------------------------

        filters = {}

        if company:
            filters["custom_client_company"] = company

        if region:
            filters["custom_region_name"] = region

        # ----------------------------------------------------
        # 3. SERVICE VERTICAL FILTER
        # ----------------------------------------------------

        matching_parent_names = None

        if service_vertical:

            matching_parent_names = set()

            child_rows = frappe.get_all(
                CHILD_DOCTYPE,
                filters={
                    "service_vertical_items": service_vertical,
                    "parenttype": "Lead",
                    "parentfield": CHILD_PARENTFIELD
                },
                fields=["parent"],
                limit_page_length=0
            )

            for row in child_rows:

                if row.parent:
                    matching_parent_names.add(row.parent)

            # No Lead records have this service vertical.
            if not matching_parent_names:

                return {
                    "leads": [],
                    "total": 0,
                    "requires_filter": False
                }

        # ----------------------------------------------------
        # 4. FETCH PERMITTED LEADS
        # ----------------------------------------------------

        leads = []

        if matching_parent_names is not None:

            # Process large parent-name collections in batches.
            for batch in _chunks(sorted(matching_parent_names)):

                batch_filters = {
                    key: value
                    for key, value in filters.items()
                }

                batch_filters["name"] = ["in", batch]

                batch_leads = _get_visible_leads(
                    filters=batch_filters,
                    fields=LEAD_FIELDS
                )

                leads.extend(batch_leads)

        else:

            # Company/region filters are applied directly
            # by the database.
            leads = _get_visible_leads(
                filters=filters,
                fields=LEAD_FIELDS
            )

        if not leads:

            return {
                "leads": [],
                "total": 0,
                "requires_filter": False
            }

        # ----------------------------------------------------
        # 5. REMOVE DUPLICATE LEADS
        # ----------------------------------------------------

        unique_leads = []
        seen_names = set()

        for lead in leads:

            if lead.name in seen_names:
                continue

            seen_names.add(lead.name)
            unique_leads.append(lead)

        leads = unique_leads

        # ----------------------------------------------------
        # 6. FETCH SERVICE VERTICALS IN BATCHES
        # ----------------------------------------------------

        lead_names = [
            lead.name for lead in leads
        ]

        service_map = _get_service_rows(
            lead_names,
            service_vertical=service_vertical
        )

        # ----------------------------------------------------
        # 7. BUILD HIERARCHY DATA
        # ----------------------------------------------------

        result = []

        for lead in leads:

            lead_data = _build_lead_data(
                lead,
                service_map
            )

            result.append(lead_data)

        # ----------------------------------------------------
        # 8. STABLE SORTING (ranked leads first inside a group)
        # ----------------------------------------------------

        result.sort(
            key=lambda item: (
                (item.get("client_company") or "").lower(),
                (item.get("region") or "").lower(),
                (item.get("qualification") or "").lower(),
                *rank_sort_key(
                    item.get(RANK_FIELD),
                    item.get("lead_name"),
                    item.get("name")
                )
            )
        )

        # ----------------------------------------------------
        # 9. RESPONSE
        # ----------------------------------------------------

        return {
            "leads": result,
            "total": len(result),
            "requires_filter": False
        }

    except frappe.ValidationError:
        raise

    except Exception:

        frappe.log_error(
            message=frappe.get_traceback(),
            title="Client Hierarchy - Data Fetch Error"
        )

        frappe.throw(
            _("Unable to load client hierarchy. "
              "Please check the Error Log.")
        )


# ============================================================
# DRAG-AND-DROP RANKING API
# ============================================================

@frappe.whitelist(methods=["POST"])
def reorder_leads(
    company=None,
    region=None,
    service_vertical=None,
    qualification=None,
    lead=None,
    target_lead=None,
    position=None
):
    """
    Move `lead` before/after `target_lead` inside its ranking group and
    renumber the group 1..N.

    Returns {"updated": {lead: number}, "order": [lead, ...], "total": N}.
    Runs in one transaction: any exception rolls everything back.
    """

    try:

        key = GroupKey(
            company=_clean_text(company, _("Company"), required=False),
            region=_clean_text(region, _("Region"), required=False),
            service_vertical=_clean_text(service_vertical, _("Service Vertical"), required=False),
            qualification=_clean_text(qualification, _("Qualification"), required=False),
        )

        lead = _clean_text(lead, _("Lead"))
        target_lead = _clean_text(target_lead, _("Target Lead"))
        position = _clean_text(position, _("Position"))

        return LeadReorderService().move(lead, target_lead, position, key)

    except (frappe.ValidationError, frappe.PermissionError):
        raise

    except Exception:

        frappe.log_error(
            message=frappe.get_traceback(),
            title="Client Hierarchy - Reorder Error"
        )

        frappe.throw(
            _("Unable to save the new lead order. "
              "No changes were made. Please check the Error Log.")
        )