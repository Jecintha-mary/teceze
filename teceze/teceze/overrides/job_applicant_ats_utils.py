
#  ATS RESUME SCORING
import html
import os
import re
import json
from collections import Counter
from datetime import date

import frappe
from frappe import _
from frappe.utils import flt, strip_html
from rapidfuzz import fuzz

WEIGHTS_CONFIG = "Ats Score Configuration"
WEIGHT_FIELDS = {"skills": "required_skills", "description": "job_description", "experience": "work_experience"}
JOB_OPENING_FIELDS = {
	"skills": "custom_required_skills",
	"description": "description",
	"experience": "custom_work_experience",
}
FUZZY_THRESHOLD = 85
DESCRIPTION_KEYWORDS = 30
MAX_FILE_SIZE_MB = 10
MAX_PDF_PAGES = 10

STOPWORDS = frozenset(
	"""
	a about above after again all also an and any are as at be been being both but by can could did do
	does during each etc for from had has have he her here his how i if in into is it its just may more
	most must my no not of on once only or other our out over per same she should so some such than that
	the their them then there these they this those through to too under until up us very via was we
	were what when where which while who why will with within without would you your
	ability able apply applicant candidate candidates company daily day description duties duty ensure
	excellent experience experienced good great help including job jobs looking minimum new one
	opportunity plus position preferred related required requirement requirements responsibilities
	responsibility role roles skill skills strong team teams two using well work working year years
	""".split()
)

TOKEN = re.compile(r"[a-z0-9][a-z0-9+#]*(?:[./][a-z0-9+#]+)*")
EDUCATION = re.compile(
	r"\b(b\.?\s?e|b\.?\s?tech|m\.?\s?tech|b\.?\s?sc|m\.?\s?sc|b\.?\s?com|m\.?\s?com|bca|mca|mba|bachelor|"
	r"master|degree|diploma|university|college|school|institute|hsc|sslc|cgpa|gpa|graduat\w*|education)\b",
	re.IGNORECASE,
)
EXPLICIT_YEARS = re.compile(
	r"(\d{1,2}(?:\.\d{1,2})?)\s*\+?\s*(?:years?|yrs?)(?:\s+of)?(?:\s+[\w-]+){0,3}\s+(?:experience|exposure)"
	r"|experience\s*(?:of|:|-)?\s*(\d{1,2}(?:\.\d{1,2})?)\s*\+?\s*(?:years?|yrs?)",
	re.IGNORECASE,
)
YEAR_RANGE = re.compile(
	r"\b((?:19|20)\d{2})\s*(?:-|–|—|to|till|until)\s*"
	r"(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*|\d{1,2}\s*/\s*)?"
	r"((?:19|20)\d{2}|present|current|now|date)\b",
	re.IGNORECASE,
)


class ATSResumeError(Exception):
	"""Resume could not be read; the message is safe to show to the user."""


def calculate_ats_score(applicant) -> dict | None:
	"""ATS Score of the applicant's resume against the linked Job Opening: {"score", "breakdown"}.

	Returns None when there is no Job Opening or resume. Raises ATSResumeError for unreadable resumes.
	"""
	if not applicant.job_title or not (applicant.cover_letter or applicant.resume_attachment):
		return None

	opening = get_job_opening_details(applicant.job_title)
	if opening is None:
		return None

	resume_text = "\n".join(
		[applicant.cover_letter or "", get_resume_text(applicant.resume_attachment) if applicant.resume_attachment else ""]
	)
	return score_resume(resume_text, opening)


def score_resume(resume_text: str, opening: dict) -> dict:
	weights = get_weights()
	resume = _prepare(resume_text)

	parts = {
		"skills": _score_skills(opening.get("skills"), resume),
		"description": _score_description(opening.get("description"), resume),
		"experience": _score_experience(opening.get("experience"), resume),
	}
	parts = {key: part for key, part in parts.items() if part}

	total = sum(weights[key] for key in parts)

	for key, part in parts.items():
		part["weight"] = flt(weights[key] * 100 / total, 2) if total else 0
		part["points"] = flt(part["weight"] * part["score"] / 100, 2)

	score = min(flt(sum(p["points"] for p in parts.values()), 2), 100)

	return {"score": score, "breakdown": parts}

def get_weights() -> dict:
	"""Weights from Ats Score Configuration (cached by Frappe, refreshed when HR saves it)."""
	config = frappe.get_cached_doc(WEIGHTS_CONFIG)
	return {key: flt(config.get(field)) for key, field in WEIGHT_FIELDS.items()}


def get_job_opening_details(job_opening: str) -> dict | None:
	values = frappe.db.get_value(
		"Job Opening",
		job_opening,
		[JOB_OPENING_FIELDS["description"], JOB_OPENING_FIELDS["experience"]],
		as_dict=True,
	)
	if not values:
		return None

	return {
		"skills": get_opening_skills(job_opening),
		"description": values.get(JOB_OPENING_FIELDS["description"]),
		"experience": values.get(JOB_OPENING_FIELDS["experience"]),
	}


def get_opening_skills(job_opening: str) -> str:
	doc = frappe.get_doc("Job Opening", job_opening)
	names = []

	for field in doc.meta.fields:
		if field.fieldtype not in ("Table", "Table MultiSelect"):
			continue
		link = next(
			(f for f in frappe.get_meta(field.options).fields
			 if f.fieldtype == "Link" and f.options == "Required Skills"),
			None,
		)
		if link:
			names += [row.get(link.fieldname) for row in doc.get(field.fieldname) or []]

	skills = [
		frappe.db.get_value("Required Skills", n, "skills") or n
		for n in dict.fromkeys(names) if n
	]
	return "\n".join(skills)


def get_resume_text(file_url: str, docx_reader=None) -> str:
	"""Text of an uploaded PDF/DOCX resume (local or S3)."""
	import tempfile
	from urllib.parse import parse_qs, urlparse

	file_name = frappe.db.get_value("File", {"file_url": file_url}, "name")
	if not file_name:
		raise ATSResumeError(_("Resume file not found."))
	file = frappe.get_doc("File", file_name)

	extension = os.path.splitext(file.file_name or "")[1].lower()
	if extension not in (".pdf", ".docx"):
		raise ATSResumeError(_("Only PDF and DOCX resumes can be read."))
	reader = _read_pdf if extension == ".pdf" else (docx_reader or _read_docx)

	try:
		# S3 private: key is in the URL
		key = parse_qs(urlparse(file_url).query).get("key", [None])[0]
		# S3 public (CloudFront): key is in content_hash
		if not key and file_url.startswith(("http://", "https://")):
			key = file.content_hash

		if key:  # S3
			from frappe_s3_attachment.controller import S3Operations

			with tempfile.NamedTemporaryFile(suffix=extension) as tmp:
				tmp.write(S3Operations().read_file_from_s3(key)["Body"].read())
				tmp.flush()
				text = reader(tmp.name)
		else:  # local: /files/ or /private/files/
			text = reader(file.get_full_path())
	except Exception as e:
		frappe.log_error(title="Resume read failed", message=frappe.get_traceback())
		raise ATSResumeError(_("Could not read the resume.")) from e

	if not text.strip():
		raise ATSResumeError(_("No text found in the resume."))
	return text

@frappe.whitelist()
def get_skill_rows(skills):
    if not (frappe.has_permission("Job Applicant", "create")
            or frappe.has_permission("Job Applicant", "write")):
        frappe.throw(_("Not permitted."), frappe.PermissionError)

    names = []
    for skill in filter(None, map(str.strip, skills.split(","))):
        name = frappe.db.get_value("Required Skills", {"skills": skill}, "name")
        if not name:
            name = frappe.get_doc(
                {"doctype": "Required Skills", "skills": skill}
            ).insert(ignore_permissions=True).name
        names.append(name)

    return list(dict.fromkeys(names))

def _is_spaced_out(text: str) -> bool:
	words = text.split()
	return bool(words) and sum(len(w) == 1 for w in words) / len(words) > 0.4


def _read_pdf(path: str) -> str:
	from pypdf import PdfReader

	reader = PdfReader(path)
	if reader.is_encrypted:
		reader.decrypt("")
	text = "\n".join(page.extract_text() or "" for page in reader.pages[:MAX_PDF_PAGES])

	if not _is_spaced_out(text):
		return text

	import pdfplumber

	with pdfplumber.open(path) as pdf:
		return "\n".join(
			page.extract_text(x_tolerance=1.5) or "" for page in pdf.pages[:MAX_PDF_PAGES]
		)


def _read_docx(path: str) -> str:
	"""Read DOCX text using only the standard library."""
	import zipfile
	from xml.etree import ElementTree

	ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
	lines = []

	with zipfile.ZipFile(path) as docx_file:
		parts = [
			name for name in docx_file.namelist()
			if re.fullmatch(r"word/(document|header\d*|footer\d*)\.xml", name)
		]
		for part in parts:
			root = ElementTree.fromstring(docx_file.read(part))
			for paragraph in root.iter(f"{ns}p"):
				lines.append("".join(node.text or "" for node in paragraph.iter(f"{ns}t")))

	return "\n".join(lines)


def _normalize(text: str | None) -> str:
	"""Lowercase, keep tech characters (+ # . /) and collapse spaces: "TCP / IP" -> "tcp/ip"."""
	# tags become spaces, so "<p>years</p><p>Employment" does not glue into "yearsemployment"
	text = html.unescape(re.sub(r"<[^>]+>", " ", text or "")).lower()
	text = re.sub(r"[^\w+#./]+", " ", text)
	text = re.sub(r"\.(?=\s|$)", " ", text)  # full stops ending a word: "python." -> "python"
	return re.sub(r"\s+", " ", re.sub(r"\s*/\s*", "/", text)).strip()


def _tokens(normalized_text: str) -> list[str]:
	return [t for t in TOKEN.findall(normalized_text) if len(t) >= 2 and not t.isdigit()]


def _stem(word: str) -> str:
	for suffix in ("ations", "ation", "ings", "ing", "ies", "ers", "er", "ed", "es", "s"):
		if word.endswith(suffix) and len(word) - len(suffix) >= 3:
			return word[: -len(suffix)]
	return word


def _prepare(resume_text: str) -> dict:
	text = _normalize(resume_text)
	words = set(_tokens(f"{text} {text.replace('/', ' ')}"))
	return {"raw": resume_text, "text": text, "stems": {_stem(w) for w in words}}


def _score_skills(skills: str | None, resume: dict) -> dict | None:
	"""Share of Required Skills found. "ospf (open shortest path first)" matches either form."""
	matched, missing, seen = [], [], set()
	for raw in re.split(r"[,;\n]+", strip_html(skills or "")):
		if raw.strip().endswith(":") or _normalize(raw) in ("required skills", "technical skills", "skills"):
			continue  # a heading line like "Technical Skills:", not a skill
		raw = re.sub(r"^\s*(and|or)\s+", "", raw, flags=re.IGNORECASE)  # "HTML, CSS, and Bootstrap"
		aliases = [_normalize(raw)]
		if alias := re.match(r"^(.*?)\s*\((.+)\)$", raw.strip()):
			aliases += [_normalize(a) for a in alias.groups()]
		aliases += [re.sub(r"\.js\b", "", a) for a in aliases if ".js" in a]  # "react.js" also matches "react"
		aliases = [a for a in aliases if a]
		if aliases and aliases[0] not in seen:
			seen.add(aliases[0])
			(matched if _skill_in_resume(aliases, resume) else missing).append(aliases[0])

	if not matched and not missing:
		return None
	return {"score": 100.0 * len(matched) / (len(matched) + len(missing)), "matched": matched, "missing": missing}


def _skill_in_resume(aliases: list[str], resume: dict) -> bool:
	text = resume["text"]
	for alias in aliases:
		# 1. exact phrase as whole words (substring check first, it is much faster)
		if alias in text and re.search(rf"(?<!\w){re.escape(alias)}(?!\w)", text):
			return True
		# 2. every word of a multi-word skill present: "cisco switches/routers"
		words = [w for w in re.split(r"[\s/]+", alias) if len(w) >= 2 and w not in STOPWORDS]
		if len(words) >= 2 and all(_stem(w) in resume["stems"] for w in words):
			return True
	# 3. fuzzy match for spelling variants; short skills like "ip" must match exactly
	return any(len(a) >= 5 and fuzz.partial_ratio(a, text) >= FUZZY_THRESHOLD for a in aliases)


def _score_description(description: str | None, resume: dict) -> dict | None:
	"""Share of the Job Description's most frequent keywords found in the resume."""
	counts = Counter(t for t in _tokens(_normalize(description)) if len(t) >= 3 and t not in STOPWORDS)
	keywords, seen_stems = [], set()
	for token, _count in counts.most_common():  # most frequent first; one word per stem
		token_stem = _stem(token)
		if token_stem not in seen_stems:
			seen_stems.add(token_stem)
			keywords.append(token)
			if len(keywords) == DESCRIPTION_KEYWORDS:
				break
	if not keywords:
		return None

	matched = [k for k in keywords if _stem(k) in resume["stems"]]
	missing = [k for k in keywords if k not in matched]
	return {"score": 100.0 * len(matched) / len(keywords), "matched": matched, "missing": missing}


def _score_experience(band: str | None, resume: dict) -> dict | None:
	"""Resume years vs the minimum of the Work Experience band ("Fresher", "2-4 years", "5+ years")."""
	band = (band or "").strip()
	numbers = re.findall(r"\d+(?:\.\d+)?", band)
	# "Fresher" (or a band like "0-2 years") is no experience requirement: treated as not given
	if not numbers or "fresher" in band.lower() or float(numbers[0]) <= 0:
		return None

	minimum = float(numbers[0])
	years = _experience_years(resume["raw"])
	score = 100.0 if years >= minimum else 100.0 * years / minimum
	return {"score": score, "required": band, "resume_years": years}


def _experience_years(resume_text: str) -> float:
	"""Higher of the stated years and the years from work dates (education section skipped)."""
	stated = [flt(m.group(1) or m.group(2)) for m in EXPLICIT_YEARS.finditer(resume_text)]
	stated = max((y for y in stated if 0 < y <= 40), default=0)

	this_year = date.today().year
	ranges, in_education = [], False

	for line in resume_text.splitlines():
		heading = line.strip().rstrip(":").strip().lower()
		if heading in ("education", "educational qualification", "academic details", "academics"):
			in_education = True
			continue
		if heading in ("experience", "work experience", "professional experience",
				"employment history", "skills", "technical skills", "projects", "certifications"):
			in_education = False
		if in_education or EDUCATION.search(line):
			continue
		for start, end in YEAR_RANGE.findall(line):
			ranges.append((int(start), int(end) if end[:1].isdigit() else this_year))

	total, covered_until = 0, 0
	for start, end in sorted(ranges):
		if end <= this_year:
			total += max(0, end - max(start, covered_until))  # overlapping jobs counted once
			covered_until = max(covered_until, end)

	return float(max(stated, min(total, 40)))


# SCREENING CONFIGURATION AND CALCULATIONS

SCREENING_CONFIG = "Ats Score Configuration"


# COMMON HELPERS

def _get_screening_value(doc, fieldname):
    """Get a field value safely as a trimmed string."""

    if not fieldname:
        return None

    value = doc.get(fieldname)

    if value is None:
        return None

    value = str(value).strip()

    return value or None


def _get_screening_skills(doc, fieldname):
    """Get skill names from a Table MultiSelect field."""

    if not fieldname:
        return set()

    rows = doc.get(fieldname) or []

    return {
        str(row.get("required_skills")).strip().casefold()
        for row in rows
        if row.get("required_skills")
    }


def _get_screening_number(value):
    """Convert a valid numeric value to a float."""

    if value is None or str(value).strip() == "":
        return None

    value = str(value).strip()

    if not re.fullmatch(r"-?\d+(?:\.\d+)?", value):
        return None

    return flt(value)


def _validate_screening_field(doctype, fieldname):
    """Check whether the configured field exists."""

    if not fieldname:
        frappe.throw(
            _("A screening field is missing in the configuration.")
        )

    if not frappe.get_meta(doctype).has_field(fieldname):
        frappe.throw(
            _("Field {0} does not exist in {1}.").format(
                fieldname, doctype
            )
        )

# GET SCREENING CONFIGURATION FIELDS

@frappe.whitelist()
def get_screening_fields(doctype):
    """Return eligible fields for screening configuration."""

    allowed_doctypes = (
        "Job Opening",
        "Job Applicant"
    )

    if doctype not in allowed_doctypes:
        frappe.throw(_("Invalid DocType."))

    meta = frappe.get_meta(doctype)

    excluded_fieldtypes = {
        "Section Break",
        "Column Break",
        "Tab Break",
        "HTML",
        "Button",
        "Table",
        "Table MultiSelect",
        "Attach",
        "Attach Image",
        "Image",
        "Password",
        "Read Only",
        "Fold",
    }

    fields = []

    for df in meta.fields:

        if not df.fieldname:
            continue

        if df.fieldtype in excluded_fieldtypes:
            continue

        if df.hidden:
            continue

        fields.append({
            "fieldname": df.fieldname,
            "label": df.label or df.fieldname,
            "fieldtype": df.fieldtype,
            "options": df.options
        })

    return fields


# COMPARISON METHOD 1: SKILLS MATCH

def calculate_skills_match(
    job_opening,
    job_applicant,
    opening_field,
    applicant_field
):
    """Calculate the percentage of required skills matched."""

    required_skills = _get_screening_skills(
        job_opening, opening_field
    )

    applicant_skills = _get_screening_skills(
        job_applicant, applicant_field
    )

    if not required_skills:
        return 0.0

    matched_skills = required_skills.intersection(
        applicant_skills
    )

    return round(
        len(matched_skills) / len(required_skills) * 100,
        2
    )


# COMPARISON METHOD 2: EXACT MATCH

def calculate_exact_match(
    job_opening,
    job_applicant,
    opening_field,
    applicant_field
):
    """Return 100 when both values are equal."""

    opening_value = _get_screening_value(
        job_opening, opening_field
    )

    applicant_value = _get_screening_value(
        job_applicant, applicant_field
    )

    if opening_value is None or applicant_value is None:
        return 0.0

    return (
        100.0
        if opening_value.casefold() == applicant_value.casefold()
        else 0.0
    )


# COMPARISON METHOD 3: PARTIAL MATCH

def calculate_partial_match(
    job_opening,
    job_applicant,
    opening_field,
    applicant_field
):
    """Return 100 when the opening value appears in applicant value."""

    opening_value = _get_screening_value(
        job_opening, opening_field
    )

    applicant_value = _get_screening_value(
        job_applicant, applicant_field
    )

    if opening_value is None or applicant_value is None:
        return 0.0

    return (
        100.0
        if opening_value.casefold() in applicant_value.casefold()
        else 0.0
    )


# COMPARISON METHOD 4: MINIMUM REQUIREMENT

def calculate_minimum_requirement(
    job_opening,
    job_applicant,
    opening_field,
    applicant_field
):
    """Check whether the applicant meets the minimum requirement."""

    minimum_value = _get_screening_number(
        job_opening.get(opening_field)
    )

    applicant_value = _get_screening_number(
        job_applicant.get(applicant_field)
    )

    if minimum_value is None or applicant_value is None:
        return 0.0

    return (
        100.0
        if applicant_value >= minimum_value
        else 0.0
    )


# COMPARISON METHOD 5: RANGE MATCH


def calculate_range_match(
    job_opening,
    job_applicant,
    opening_field,
    applicant_field
):
    """Check whether the applicant value falls within a range."""

    range_value = _get_screening_value(
        job_opening, opening_field
    )

    applicant_value = _get_screening_number(
        job_applicant.get(applicant_field)
    )

    if range_value is None or applicant_value is None:
        return 0.0

    number_pattern = r"-?\d+(?:\.\d+)?"

    range_match = re.fullmatch(
        rf"\s*({number_pattern})\s*(?:to|[-–—])\s*({number_pattern})\s*",
        range_value,
        re.IGNORECASE
    )

    if not range_match:
        return 0.0

    minimum = flt(range_match.group(1))
    maximum = flt(range_match.group(2))

    if minimum > maximum:
        return 0.0

    return (
        100.0
        if minimum <= applicant_value <= maximum
        else 0.0
    )


# COMPARISON METHOD MAPPING

SCREENING_COMPARISON_METHODS = {
    "Skills Match": calculate_skills_match,
    "Exact Match": calculate_exact_match,
    "Partial Match": calculate_partial_match,
    "Minimum Requirement": calculate_minimum_requirement,
    "Range Match": calculate_range_match,
}



# WEIGHTED SCREENING SCORE CALCULATION

def calculate_configured_skills_score(
    job_opening,
    job_applicant
):
    """Calculate weighted screening score from enabled criteria."""

    config = frappe.get_cached_doc(SCREENING_CONFIG)

    opening = (
        frappe.get_doc("Job Opening", job_opening)
        if isinstance(job_opening, str)
        else job_opening
    )

    applicant = (
        frappe.get_doc("Job Applicant", job_applicant)
        if isinstance(job_applicant, str)
        else job_applicant
    )

    if opening.doctype != "Job Opening":
        frappe.throw(_("Invalid Job Opening document."))

    if applicant.doctype != "Job Applicant":
        frappe.throw(_("Invalid Job Applicant document."))

    criteria = [
        row
        for row in (config.get("screening_criteria") or [])
        if row.enabled
    ]

    if not criteria:
        frappe.throw(
            _("No enabled screening criteria found in Ats Score Configuration.")
        )

    total_weight = sum(
        flt(row.score_percentage)
        for row in criteria
    )

    if round(total_weight, 2) != 100:
        frappe.throw(
            _("Enabled screening criteria must total 100%. Current total: {0}%").format(
                round(total_weight, 2)
            )
        )

    total_score = 0.0
    breakdown = []

    opening_meta = frappe.get_meta("Job Opening")
    applicant_meta = frappe.get_meta("Job Applicant")

    for row in criteria:

        method = row.comparison_method

        comparison_function = SCREENING_COMPARISON_METHODS.get(
            method
        )

        if not comparison_function:
            frappe.throw(
                _("Unsupported comparison method: {0}").format(
                    method
                )
            )

        opening_field = row.job_opening_field
        applicant_field = row.job_applicant_field

        _validate_screening_field(
            "Job Opening",
            opening_field
        )

        _validate_screening_field(
            "Job Applicant",
            applicant_field
        )

        weight = flt(row.score_percentage)

        if weight <= 0:
            frappe.throw(
                _("Screening weight must be greater than zero for {0}.").format(
                    method
                )
            )

        match_percentage = comparison_function(
            opening,
            applicant,
            opening_field,
            applicant_field
        )

        contribution = match_percentage * weight / 100

        total_score += contribution

        opening_df = opening_meta.get_field(opening_field)
        applicant_df = applicant_meta.get_field(applicant_field)

        breakdown.append({
            "comparison_method": method,
            "job_opening_field": opening_field,
            "job_opening_label": (
                opening_df.label if opening_df else opening_field
            ),
            "job_applicant_field": applicant_field,
            "job_applicant_label": (
                applicant_df.label if applicant_df else applicant_field
            ),
            "match_percentage": round(match_percentage, 2),
            "weight": weight,
            "contribution": round(contribution, 2)
        })

    return {
        "score": round(total_score, 2),
        "total_weight": round(total_weight, 2),
        "breakdown": breakdown
    }

# RESUME SCREENING API
@frappe.whitelist()
def get_configured_screening_score(job_applicant):
    """Get configured screening score for a Job Applicant."""

    if not job_applicant:
        frappe.throw(_("Job Applicant is required."))

    applicant = frappe.get_doc(
        "Job Applicant",
        job_applicant
    )

    applicant.check_permission("read")

    if not applicant.job_title:
        frappe.throw(
            _("Please select a Job Opening first.")
        )

    opening = frappe.get_doc(
        "Job Opening",
        applicant.job_title
    )

    opening.check_permission("read")

    return calculate_configured_skills_score(
        opening,
        applicant
    )


# SAVE RESUME SCREENING RESULTS

@frappe.whitelist()
def save_resume_screening(job_applicant, action, remarks=None):
    """Save screening score and decision for a Job Applicant."""

    if not job_applicant:
        frappe.throw(_("Job Applicant is required."))

    if action not in ("Select", "Reject"):
        frappe.throw(_("Invalid screening action."))

    remarks = (remarks or "").strip()

    if not remarks:
        frappe.throw(_("Please enter screening remarks."))

    applicant = frappe.get_doc(
        "Job Applicant",
        job_applicant
    )

    applicant.check_permission("write")

    if applicant.docstatus != 0:
        frappe.throw(
            _("Only saved Job Applicants can be screened.")
        )

    if applicant.workflow_state != "Associated":
        frappe.throw(
            _("Applicant must be in Associated to complete screening.")
        )

    # Check whether the user has the configured workflow action.
    from frappe.model.workflow import get_transitions

    available_transitions = get_transitions(applicant)

    allowed_actions = [
        transition.get("action")
        for transition in available_transitions
    ]

    if "Resume Screening" not in allowed_actions:
        frappe.throw(
            _("You are not permitted to complete resume screening.")
        )

    if not applicant.job_title:
        frappe.throw(
            _("Please select a Job Opening before screening.")
        )

    opening = frappe.get_doc(
        "Job Opening",
        applicant.job_title
    )

    opening.check_permission("read")

    result = calculate_configured_skills_score(
        opening,
        applicant
    )

    if action == "Select":
        workflow_state = "Screening Finalized"
        screening_result = "Selected"
    else:
        workflow_state = "Rejected"
        screening_result = "Rejected"

    frappe.db.set_value(
        "Job Applicant",
        applicant.name,
        {
            "custom_screening_score": result["score"],
            "custom_screening_result": screening_result,
            "custom_screening_remarks": remarks,
            "custom_screened_by": frappe.session.user,
            "custom_screened_on": frappe.utils.now_datetime(),
            "custom_screening_criteria_results": json.dumps(
                result["breakdown"],
                indent=2
            ),
            "workflow_state": workflow_state,
            "status": workflow_state
        },
        update_modified=True
    )

    return {
        "success": True,
        "score": result["score"],
        "result": screening_result,
        "workflow_state": workflow_state,
        "status": workflow_state,
        "message": _("Resume screening completed successfully.")
    }
@frappe.whitelist()
def preview_ats_score(job_title=None, resume_attachment=None, cover_letter=None):
	"""Score for an applicant form that is not saved yet."""
	frappe.has_permission("Job Applicant", "write", throw=True)

	if resume_attachment:
		file_name = frappe.db.get_value("File", {"file_url": resume_attachment}, "name")
		if file_name:
			frappe.get_doc("File", file_name).check_permission("read")

	try:
		result = calculate_ats_score(frappe._dict(
			job_title=job_title,
			resume_attachment=resume_attachment,
			cover_letter=cover_letter,
		))
	except ATSResumeError as e:
		frappe.throw(str(e))

	return round(result["score"]) if result else 0
@frappe.whitelist()
def get_ats_breakdown(job_applicant):
	"""Score details for the breakdown box."""
	applicant = frappe.get_doc("Job Applicant", job_applicant)
	applicant.check_permission("read")

	result = calculate_ats_score(applicant)
	return result["breakdown"] if result else {}

@frappe.whitelist()
def get_resume_experience(resume_attachment):
	frappe.has_permission("Job Applicant", "write", throw=True)
	file_name = frappe.db.get_value("File", {"file_url": resume_attachment}, "name")
	if file_name:
		frappe.get_doc("File", file_name).check_permission("read")
	return _experience_years(get_resume_text(resume_attachment))
