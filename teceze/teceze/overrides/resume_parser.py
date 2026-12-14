from curses import meta
import os
import re
import sys

import frappe
from frappe import _

from frappe.model import meta
from frappe.utils import data
from teceze.teceze.overrides.job_applicant_ats_utils import (
	ATSResumeError,
	get_resume_text,
)
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")

# 10-15 digit numbers with optional +, spaces, dots, dashes, brackets
PHONE_RE = re.compile(r"(?<![\w/])(\+?\d[\d\s().\-]{8,18}\d)(?!\w)")

LINKEDIN_RE = re.compile(
	r"(?:https?://)?(?:[\w\-]+\.)?linkedin\.com/(?:in|pub)/[\w\-%./]+", re.IGNORECASE
)
GITHUB_RE = re.compile(r"(?:https?://)?(?:www\.)?github\.com/[\w\-]+", re.IGNORECASE)

NAME_SKIP_RE = re.compile(
	r"resume|curriculum|vitae|\bcv\b|profile|summary|objective|contact|address|e-?mail|phone|"
	r"mobile|linkedin|github|http|www|@|\d|education|experience|skills|projects?|career|"
	r"declaration|personal|details",
	re.IGNORECASE,
)
NAME_WORD_RE = re.compile(r"[^\W\d_]+(?:[.'’\-][^\W\d_]+)*\.?")

SKILL_HEAD_RE = re.compile(
	r"^\s*(?:(?:core\s+)?technical\s+skills?|key\s+skills?|core\s+(?:competenc\w+|skills?)|"
	r"skills?(?:\s+set)?|skills?\s*&\s*tools|(?:tools\s*(?:&|and)\s*)?technologies)"
	r"\s*:?\s*(.*)$",
	re.IGNORECASE,
)

STOP_HEAD_RE = re.compile(
	r"^\s*(?:(?:[a-z&]+\s+){0,3}experience|employment|education|"
	r"academic\w*|(?:[a-z&]+\s+){0,2}projects?|certifications?|achievements?|summary|objective|profile|"
	r"languages?|interests|hobbies|declaration|personal\s+details|references)\s*:?\s*$",
	re.IGNORECASE,
)

MAX_SKILLS = 40

@frappe.whitelist()
def parse_resume(file_url, country=None):
	if not file_url:
		return {"fields": {}, "error": _("No resume attached.")}

	if not (
		frappe.has_permission("Job Applicant", "create")
		or frappe.has_permission("Job Applicant", "write")
	):
		frappe.throw(_("Not permitted to parse resumes."), frappe.PermissionError)

	try:
		text = _get_resume_text(file_url)
	except ATSResumeError as e:
		return {"fields": {}, "error": str(e)}
	except Exception:
		frappe.log_error(title="Resume parse failed", message=frappe.get_traceback())
		return {"fields": {}, "error": _("Could not read the resume.")}

	lines = [ln.strip() for ln in text.splitlines()]
	non_empty = [l for l in lines if l][:10]

	fields = {}
	extractors = {
		"applicant_name": lambda: _extract_name(non_empty),
		"email_id": lambda: _extract_email(text),
		"skills": lambda: _extract_skills(lines),
		"link": lambda: _extract_link(text),
	}
	for field, extractor in extractors.items():
		if value := extractor():
			fields[field] = value

	phone_country, phone = _extract_phone(text, country)
	if phone:
		fields["mobile_number"] = phone
	if phone_country:
		fields["country"] = phone_country

	return {"fields": fields}

MAX_DOCX_XML_BYTES = 30 * 1024 * 1024

W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"



def _get_resume_text(file_url):
    extension = os.path.splitext(file_url.split("?", 1)[0])[1].lower()

    if extension != ".docx":
        return get_resume_text(file_url)

    file_name = frappe.db.get_value("File", {"file_url": file_url}, "name")
    if not file_name:
        raise ATSResumeError(_("Resume file not found."))

    path = frappe.get_doc("File", file_name).get_full_path()

    if not os.path.isfile(path):
        raise ATSResumeError(_("Resume file not found."))

    try:
        text = _read_docx_in_order(path)
    except Exception as e:
        frappe.log_error(title="Resume DOCX read failed",
                         message=frappe.get_traceback())
        raise ATSResumeError(
            _("Could not read the resume. Check that it is a valid, unprotected DOCX.")
        ) from e

    if not text.strip():
        raise ATSResumeError(_("No text found in the resume."))

    return text




def _xml_parse(data):
    try:
        from defusedxml import ElementTree as ET
    except ImportError:
        frappe.throw(
            _("Secure XML parser is not installed. Please install defusedxml.")
        )
    try:
        return ET.fromstring(
            data,forbid_dtd=True,forbid_entities=True,forbid_external=True,
        )
    except ET.ParseError:
        frappe.throw(_("Invalid XML content found in the DOCX file."))
    except Exception:
        frappe.log_error(
            frappe.get_traceback(),
            "DOCX XML Parsing Error",
        )
        frappe.throw(_("Unable to read XML content from the DOCX file."))



def _para_text(p):
	"""Text of one <w:p>: runs, tabs and line breaks."""
	out = []
	for el in p.iter():
		if el.tag == W_NS + "t":
			out.append(el.text or "")
		elif el.tag == W_NS + "tab":
			out.append(" ")
		elif el.tag in (W_NS + "br", W_NS + "cr"):
			out.append("\n")
	return "".join(out)


def _walk_body(parent, lines):
	for child in parent:
		if child.tag == W_NS + "p":
			lines.append(_para_text(child))

		elif child.tag == W_NS + "tbl":
			for row in child.findall(W_NS + "tr"):
				cells = []
				for cell in row.findall(W_NS + "tc"):
					value = " ".join(
						" ".join(_para_text(p) for p in cell.iter(W_NS + "p")).split()
					)
					if value and (not cells or cells[-1] != value):
						cells.append(value)
				if len(cells) >= 2:
					lines.append(f"{cells[0]}: {', '.join(cells[1:])}")
				elif cells:
					lines.append(cells[0])

		elif child.tag == W_NS + "sdt":  # content controls wrap real content
			for content in child.findall(W_NS + "sdtContent"):
				_walk_body(content, lines)


def _read_docx_in_order(path):
	import zipfile

	lines = []
	with zipfile.ZipFile(path) as z:
		names = z.namelist()
		document = "word/document.xml"
		if document not in names:
			raise ValueError("Not a valid DOCX file")

		def read(name):
			if z.getinfo(name).file_size > MAX_DOCX_XML_BYTES:
				raise ValueError("DOCX part is too large")
			return z.read(name)

		body = _xml_parse(read("word/document.xml")).find(W_NS + "body")
		if body is not None:
			_walk_body(body, lines)

		for name in sorted(names):
			if name.startswith(("word/header", "word/footer")) and name.endswith(".xml"):
				_walk_body(_xml_parse(read(name)), lines)

	return "\n".join(lines)

def _extract_email(text):
	match = EMAIL_RE.search(text)
	return match.group(0).lower().rstrip(".") if match else ""


def _extract_name(lines):
	for line in lines[:10]:
		line = line.strip(" \t|•-–—:,")
		if not line or NAME_SKIP_RE.search(line):
			continue
		words = line.split()
		if 2 <= len(words) <= 4 and all(NAME_WORD_RE.fullmatch(w) for w in words):
			return " ".join(w.capitalize() if w.isupper() else w for w in words)
	return ""


def _extract_link(text):
	for pattern in (LINKEDIN_RE, GITHUB_RE):
		match = pattern.search(text)
		if match:
			url = match.group(0).rstrip(".,);/")
			return url if url.lower().startswith("http") else "https://" + url
	return ""


def _extract_skills(lines):
	items = []
	collecting = False
	taken = 0

	for line in lines:
		line = line.strip()
		if not collecting:
			match = SKILL_HEAD_RE.match(line)
			if not match:
				continue
			collecting = True
			rest = match.group(1).strip()
			if rest:
				items.append(rest)
			continue
		if STOP_HEAD_RE.match(line) or taken >=20:
			break
		if line:
			items.append(line)
			taken += 1
	skills, seen = [], set()
	seen=set()
	for chunk in items:
		if ":" in chunk:
			chunk = chunk.split(":", 1)[1]
		chunk = re.sub(r"\([^)]*\)", "", chunk)
		parts = re.split(r"[,;|•·●▪◦]+", chunk)
		for part in parts:
			skill = part.strip(" \t-–—*")
			if not (2 <= len(skill) <= 40) or len(skill.split()) > 5:
				continue
			key = skill.casefold()
			if key in seen:
				continue
			seen.add(key)
			skills.append(skill)
			if len(skills) >= MAX_SKILLS:
				return ", ".join(skills)
	return ", ".join(skills)

def _country_rules():
	rows = frappe.get_all(
		"Country",
		fields=["name", "custom_phone_code", "custom_max_length"],
		filters={"custom_phone_code": ["is", "set"]},
	)
	return [
        {"name": row.name,"code": code,"length": length,}
        for row in rows
        if (code := re.sub(r"\D", "", row.custom_phone_code or ""))
        and (length := int(row.custom_max_length or 0))
    ]


def _fit_to_country(digits, rule):
	code, length = rule["code"], rule["length"]
	if digits.startswith(code) and len(digits) == len(code) + length:
		return digits[len(code):]
	if len(digits) == length:
		return digits
	if digits.startswith("0") and len(digits) - 1 == length:
		return digits[1:]
	return None


def _extract_phone(text, country=None):
	rules = _country_rules()
	by_name = {rule["name"]: rule for rule in rules}

	default_country = country or frappe.db.get_single_value(
        "System Settings", "country"
    )

	for match in PHONE_RE.finditer(text):
		raw = match.group(1).strip()
		digits = re.sub(r"\D", "", raw)

		if not 10 <= len(digits) <= 15:
			continue

		rule = by_name.get(default_country)
		if rule and not raw.startswith("+"):
			local = _fit_to_country(digits, rule)
			if local:
				return ("" if country else rule["name"]), f"+{rule['code']}-{local}"
		sorted_rules = sorted(rules,key=lambda x: len(x["code"]),reverse=True)
		if raw.startswith("+"):
			for r in sorted_rules:
				if digits.startswith(r["code"]) and len(digits) == len(r["code"]) + r["length"]:
					if country and country != r["name"]:
						chosen = by_name.get(country)
						if not chosen or chosen["code"] != r["code"]:
							break
						r = chosen
					return ("" if country else r["name"]), f"+{r['code']}-{digits[len(r['code']):]}"

	return "", ""
FIELD_MAP = {
	"skills": "custom_required_skils",   # <-- VERIFY spelling in Customize Form (Skill Set field)
	"link": "resume_link",               # <-- VERIFY (LinkedIn / Portfolio Link). NOT resume_attachment!
}

DIRECT_FIELDS = (
	"job_title",
	"custom_work_type",
	"applicant_name",
	"email_id",
	"custom_mobile_number",
	"country",
	"resume_attachment",
)



@frappe.whitelist()
def create_applicant_from_resume(data):
	"""Create a Job Applicant from the values confirmed in the dialog.

	All normal validations in job_applicant.py (phone, resume extension, ATS score,
	workflow) still run, because this uses doc.insert() with the user's permissions.
	"""
	frappe.has_permission("Job Applicant", "create", throw=True)

	data = frappe.parse_json(data) or {}
	meta = frappe.get_meta("Job Applicant")

	values = {key: data[key] for key in DIRECT_FIELDS if data.get(key)}

	for key, fieldname in FIELD_MAP.items():
		if not data.get(key) or not meta.has_field(fieldname):
			continue

		df = meta.get_field(fieldname)
		if df.fieldtype == "Table MultiSelect":
			skills = [
				skill.strip()
				for skill in data[key].split(",")
				if skill.strip()
			]
			skill_rows = []
			seen = set()
			for skill in skills:
				normalized = skill.casefold()
				if normalized in seen:
					continue
				seen.add(normalized)

				existing = frappe.db.get_value(
					"Required Skills",
					{"skills": skill},
					"name",
				)
				if not existing:
					skill_doc = frappe.get_doc({
						"doctype": "Required Skills",
						"skills": skill,
					})
					skill_doc.insert(ignore_permissions=True)
					existing = skill_doc.name

				skill_rows.append({"required_skills": existing})
			values[fieldname] = skill_rows
		else:
			values[fieldname] = data[key]


	# Same Job Opening mapping that the form JS (fetch_job_opening_details) does
	if values.get("job_title"):
		opening = frappe.db.get_value(
			"Job Opening",
			values["job_title"],
			[
				"custom_work_type",
				"department",
				"custom_department_external",
				"custom_project",
				"custom_client",
				"custom_end_clients",
			],
			as_dict=True,
		)
		if opening:
			work_type = opening.custom_work_type or values.get("custom_work_type")
			if work_type:
				values["custom_work_type"] = work_type
			if work_type == "Internal":
				values["custom_department"] = opening.department or ""
			elif work_type == "External":
				values["custom_department_external"] = opening.custom_department_external or ""
			values["custom_project"] = opening.custom_project or ""
			values["custom_client"] = opening.custom_client or ""
			values["custom_end_client"] = opening.custom_end_clients or ""

	# Drop anything that is not a real field (protects against typos in custom names)
	values = {k: v for k, v in values.items() if meta.has_field(k)}

	doc = frappe.get_doc({"doctype": "Job Applicant", **values})
	doc.insert()

	# Status / Workflow State rules:
	#   Job Opening selected     -> Associated / Associated
	#   no Job Opening           -> Open / Open   (set by validate_job_applicant)
	_apply_open_or_associated(doc)

	doc.reload()
	return {
		"name": doc.name,
		"status": doc.status,
		"workflow_state": doc.workflow_state,
	}


def _apply_open_or_associated(doc):
	"""Make sure status and workflow_state follow the Job Opening rule."""
	doc.reload()  # an after_insert hook may already have associated it

	if not doc.job_title:
		# No Job Opening -> must stay Open / Open
		if doc.status != "Open" or doc.workflow_state != "Open":
			frappe.db.set_value(
				"Job Applicant",
				doc.name,
				{"status": "Open", "workflow_state": "Open"},
				update_modified=False,
			)
		return

	# Job Opening selected -> Associated. Reuse the existing logic in job_applicant.py
	# (tries the workflow "Associate" action, falls back to setting the fields).
	if doc.workflow_state in (None, "", "Open"):
		from teceze.teceze.overrides.job_applicant import auto_associate_job_applicant

		auto_associate_job_applicant(doc)
		doc.reload()

	# The workflow can move workflow_state without touching status: keep both equal
	if doc.workflow_state == "Associated" and doc.status != "Associated":
		frappe.db.set_value(
			"Job Applicant", doc.name, "status", "Associated", update_modified=False
		)