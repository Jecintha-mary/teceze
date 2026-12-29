import datetime
import itertools
import os
import re

import frappe
from frappe import _
from frappe.model import no_value_fields

from teceze.teceze.overrides.job_applicant_ats_utils import (
    ATSResumeError,
    get_resume_text,
)

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
SKILL_LABEL_RE = re.compile(
    r"^(?:framework\s*&\s*practices|api\s*&\s*data|ci\s*/\s*cd\s*&\s*tools|"
    r"automation(?=\s+playwright)|process(?=\s+agile))[\s:]*",
    re.IGNORECASE,
)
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
EXP_STATED_RE = re.compile(
    r"(\d{1,2}(?:\.\d{1,2})?)\s*\+?\s*(?:years?|yrs?)"
    r"(?:\s*(?:and|&)?\s*(\d{1,2})\s*(?:months?|mos?))?"
    r"\s*(?:of\s+)?(?:(?:total|relevant|professional|overall|work|industry|it|hands-on)\s+)*experience",
    re.IGNORECASE,
)
EXP_LABEL_RE = re.compile(
    r"experience\s*[:\-]\s*(\d{1,2}(?:\.\d{1,2})?)\s*\+?\s*(?:years?|yrs?)",
    re.IGNORECASE,
)
TECH_WORDS_RE = re.compile(
    r"\b(?:qa|sdet|testing|test|automation|software|playwright|selenium|java|javascript|"
    r"typescript|python|api|stack|devops|cloud|data)\b",
    re.IGNORECASE,
)

EXP_HEAD_RE = re.compile(
    r"^\s*(?:(?:work|professional|employment|relevant|industry|career)\s+)?(?:experience|history)\s*:?\s*$"
    r"|^\s*employment\s*:?\s*$",
    re.IGNORECASE,
)
EXP_END_RE = re.compile(
    r"^\s*(?:education\w*|academic\w*|(?:[a-z&]+\s+){0,2}skills?|certifications?|achievements?|"
    r"(?:[a-z&]+\s+){0,2}projects?|languages?|interests|hobbies|declaration|"
    r"personal\s+details|references|objective|profile)\s*:?\s*$",
    re.IGNORECASE,
)

_MONTHS = ("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
_DATE = (
    r"(?:(?:" + "|".join(_MONTHS) + r")[a-z]*\.?,?\s*['’]?\s*|\d{1,2}\s*[/.\-]\s*)?(?:19|20)\d{2}"
)
DATE_RANGE_RE = re.compile(
    rf"({_DATE})\s*(?:-|–|—|to|till|until)\s*({_DATE}|present|current|till\s+date|date|now|ongoing)",
    re.IGNORECASE,
)
EDU_HEAD_RE = re.compile(
    r"^\s*(?:education\w*|academic\w*|qualifications?)"
    r"(?:\s+(?:qualifications?|details|background|profile))?\s*:?\s*$",
    re.IGNORECASE,
)
EDU_END_RE = re.compile(
    r"^\s*(?:(?:[a-z&]+\s+){0,2}experience|employment|(?:[a-z&]+\s+){0,2}skills?|"
    r"certifications?|achievements?|(?:[a-z&]+\s+){0,2}projects?|languages?|interests|"
    r"hobbies|declaration|personal\s+details|references|objective|summary|profile)\s*:?\s*$",
    re.IGNORECASE,
)
BULLET_RE = re.compile(r"^\s*[•·●▪◦*>\-–]\s+")
TITLE_WORDS_RE = re.compile(
    r"engineer|developer|analyst|manager|consultant|lead|architect|administrator|designer|"
    r"tester|intern|executive|associate|specialist|officer|director|programmer|recruiter|"
    r"scientist|support|head|trainee|qa\b|sde",
    re.IGNORECASE,
)
INSTITUTION_RE = re.compile(
    r"university|college|institute|school|academy|polytechnic|iit\b|nit\b", re.IGNORECASE
)
PRESENT_RE = re.compile(r"(present|current|till|date|now|ongoing)", re.IGNORECASE)

# Values MUST match the Select options of the Education doctype exactly.
_DEGREES = [
    (r"\bph\.?\s?d\b|doctorate", "Ph.D. – Doctor of Philosophy"),
    (r"\bm\.?\s?pharm", "M.Pharm – Master of Pharmacy"),
    (r"\bm\.?\s?tech\b|master of technology", "M.Tech – Master of Technology"),
    (r"\bm\.e\b\.?|master of engineering|(?-i:\bME\b)", "M.E. – Master of Engineering"),
    (r"\bmca\b|master of computer applications", "MCA – Master of Computer Applications"),
    (r"\bmba\b|\bpgdm\b|master of business administration", "MBA – Master of Business Administration"),
    (r"\bm\.?\s?com\b|master of commerce", "M.Com. – Master of Commerce"),
    (r"\bm\.?\s?sc\b|master of science", "M.Sc. – Master of Science"),
    (r"(?-i:\bM\.?A\b)|master of arts", "M.A. – Master of Arts"),
    (r"\bb\.?\s?ed\b", "B.Ed – Bachelor of Education"),
    (r"\bb\.?\s?pharm", "B.Pharm – Bachelor of Pharmacy"),
    (r"\bb\.?\s?arch\b", "B.Arch – Bachelor of Architecture"),
    (r"\bb\.?\s?tech\b|bachelor of technology", "B.Tech – Bachelor of Technology"),
    (r"\bb\.e\b\.?|bachelor of engineering|(?-i:\bBE\b)", "B.E. – Bachelor of Engineering"),
    (r"\bbca\b|bachelor of computer applications", "BCA – Bachelor of Computer Applications"),
    (r"\bbba\b|bachelor of business administration", "BBA – Bachelor of Business Administration"),
    (r"\bb\.?\s?com\b|bachelor of commerce", "B.Com. – Bachelor of Commerce"),
    (r"\bb\.?\s?sc\b|bachelor of science", "B.Sc. – Bachelor of Science"),
    (r"(?-i:\bB\.?A\b)|bachelor of arts", "B.A. – Bachelor of Arts"),
]
DEGREE_PATTERNS = [(re.compile(p, re.IGNORECASE), label) for p, label in _DEGREES]

_FIELD_OPTIONS = [
    "Nursing", "Pharmacy", "Law", "Psychology", "English", "Economics", "Marketing",
    "Human Resources", "Business Administration", "Accounting & Finance", "Commerce",
    "Chemistry", "Physics", "Mathematics", "Chemical Engineering", "Biotechnology",
    "Civil Engineering", "Mechanical Engineering", "Electrical & Electronics Engineering",
    "Electronics & Communication Engineering", "Software Engineering", "Data Analytics",
    "Data Science", "Artificial Intelligence & Machine Learning",
    "Artificial Intelligence & Data Science", "Information Technology", "Computer Science",
]
FIELD_PATTERNS = [
    (re.compile(r"\b" + re.escape(o.lower()) + r"\b"), o)
    for o in sorted(_FIELD_OPTIONS, key=len, reverse=True)
]
FIELD_ALIASES = [
    (re.compile(r"\bcse\b"), "Computer Science"),
    (re.compile(r"\bece\b"), "Electronics & Communication Engineering"),
    (re.compile(r"\beee\b"), "Electrical & Electronics Engineering"),
    (re.compile(r"\baiml\b"), "Artificial Intelligence & Machine Learning"),
    (re.compile(r"\baids\b"), "Artificial Intelligence & Data Science"),
]


def _section(lines, head_re, end_re, limit=60):
    """Non-empty lines between a section heading and the next heading."""
    out, inside = [], False
    for line in lines:
        if not inside:
            inside = bool(head_re.match(line))
            continue
        if end_re.match(line) or len(out) >= limit:
            break
        if line:
            out.append(line)
    return out


def _to_date(token, is_end):
    year, month = divmod(_month_index(token, is_end), 12)
    return f"{year}-{month + 1:02d}-01"


def _split_header(text):
    text = re.sub(r"\s+", " ", text).strip(" \t|•-–—:,()")
    parts = re.split(r"\s+at\s+|\s*[|–—@]\s*|\s+-\s+|,\s*", text, flags=re.IGNORECASE)
    return [p.strip() for p in parts if p.strip()]


def _pick_title_company(parts):
    parts = parts[:2]
    if not parts:
        return "", ""
    if len(parts) == 1:
        return (parts[0], "") if TITLE_WORDS_RE.search(parts[0]) else ("", parts[0])
    a, b = parts
    if TITLE_WORDS_RE.search(b) and not TITLE_WORDS_RE.search(a):
        return b, a
    return a, b


STRICT_TITLE_RE = re.compile(
    r"\b(?:engineer|developer|analyst|manager|consultant|lead|architect|administrator|"
    r"designer|tester|intern|executive|associate|specialist|officer|director|programmer|"
    r"recruiter|scientist|head|trainee|sde|qa|coordinator|assistant|accountant)\b",
    re.IGNORECASE,
)
YEAR_RE = re.compile(r"\b(?:19|20)\d{2}\b")


def _work_history_from_dates(section):
    rows, prev = [], ""

    for line in section:
        m = DATE_RANGE_RE.search(line)
        if not m:
            if not BULLET_RE.match(line) and len(line) <= 80:
                prev = line
            continue

        head = (line[: m.start()] + " " + line[m.end():]).strip(" \t|•-–—:,()")
        cur = _split_header(head)
        old = _split_header(prev) if prev else []

        if cur and (len(cur) >= 2 or not old or len(old[0].split()) > 6):
            parts = cur
        elif cur and old:
            parts = [old[0], cur[0]]
        else:
            parts = old

        try:
            start = _to_date(m.group(1), False)
            current = bool(PRESENT_RE.match(m.group(2).strip()))
            end = "" if current else _to_date(m.group(2), True)
        except Exception:
            continue

        title, company = _pick_title_company(parts)
        rows.append({
            "title": title[:140],
            "company": company[:140],
            "start_date": start,
            "end_date": end,
            "currently_working": 1 if current else 0,
        })
        prev = ""
        if len(rows) >= 15:
            break
    return rows


def _work_history_from_headers(section):
    """Resumes without job dates: 'Title | Company | Location' header lines."""
    rows = []
    for line in section:
        # project lines contain bullets or a year, job headers do not
        if "|" not in line or "•" in line or YEAR_RE.search(line) or BULLET_RE.match(line):
            continue

        parts = [p.strip() for p in line.split("|") if p.strip()]
        if not 2 <= len(parts) <= 3 or any(len(p) > 45 for p in parts):
            continue

        a, b = parts[0], parts[1]
        if STRICT_TITLE_RE.search(a):
            title, company = a, b
        elif STRICT_TITLE_RE.search(b):
            title, company = b, a
        else:
            continue

        row = {
            "title": title[:140],
            "company": company[:140],
            "currently_working": 0,
        }
        if len(parts) == 3:
            row["location"] = parts[2][:140]
        rows.append(row)
        if len(rows) >= 15:
            break
    return rows


def _extract_work_history(lines):
    section = _section(lines, EXP_HEAD_RE, EXP_END_RE, limit=200)
    return _work_history_from_dates(section) or _work_history_from_headers(section)


def _extract_education(lines):
    section = _section(lines, EDU_HEAD_RE, EDU_END_RE, limit=40)

    hits = []
    for i, line in enumerate(section):
        for rx, label in DEGREE_PATTERNS:
            if rx.search(line):
                hits.append((i, label))
                break

    rows = []
    for n, (i, label) in enumerate(hits[:6]):
        stop = hits[n + 1][0] if n + 1 < len(hits) else len(section)
        prev_hit = hits[n - 1][0] if n else -1
        lo = i - 1 if i - 1 > prev_hit else i  # institution may sit above the degree
        window = section[lo:min(stop, i + 4)]
        text = " ".join(window)
        low = re.sub(r"\s+(?:and|&)\s+", " & ", text.lower())

        institution = ""
        for line in window:
            for part in re.split(r"\s*[,|–—]\s*|\s+-\s+", line):
                if INSTITUTION_RE.search(part):
                    institution = re.sub(r"\s*[\(\[]?\b(?:19|20)\d{2}\b.*$", "", part).strip(" ,|-–—:")
                    break
            if institution:
                break

        field = next((o for rx, o in FIELD_ALIASES if rx.search(low)), "")
        if not field:
            field = next((o for rx, o in FIELD_PATTERNS if rx.search(low)), "Others")

        years = sorted({int(y) for y in re.findall(r"\b(?:19|20)\d{2}\b", text)})
        start = f"{years[0]}-06-01" if len(years) >= 2 else ""
        end = f"{years[-1]}-06-01" if years else ""

        grade = ""
        pct = re.search(r"(\d{1,3}(?:\.\d+)?)\s*(?:%|percent)", text, re.IGNORECASE)
        if pct:
            grade = float(pct.group(1))
        else:
            gpa = re.search(r"(?:cgpa|gpa|cpi)\s*[:\-]?\s*(\d(?:\.\d{1,2})?)", text, re.IGNORECASE)
            if gpa:
                grade = round(float(gpa.group(1)) * 10, 1)  # CGPA/10 -> percentage
        if grade != "" and not 0 < grade <= 100:
            grade = ""

        row = {
            "institution_name": institution[:140],
            "degree": label,
            "field_of_study": field,
            "start_date": start,
            "end_date": end,
        }
        if grade != "":
            row["grade"] = grade
        rows.append(row)
    return rows


TABLE_FIELDS = {
    "education_details": "custom_education_details",
    "work_history": "custom_work_history",
}


def _clean_rows(rows, child_doctype):
    """Keep only valid child values: unknown Links / Select values are blanked, so save never fails."""
    cmeta = frappe.get_meta(child_doctype)
    link_cache, out = {}, []

    for row in (rows or [])[:30]:
        clean = {}
        for df in cmeta.fields:
            val = row.get(df.fieldname)
            if val in (None, "") or df.fieldtype in no_value_fields:
                continue
            if df.fieldtype == "Link":
                key = (df.options, val)
                if key not in link_cache:
                    link_cache[key] = bool(frappe.db.exists(df.options, val))
                if not link_cache[key]:
                    continue
            elif df.fieldtype == "Select" and val not in (df.options or "").split("\n"):
                continue
            clean[df.fieldname] = val
        if clean:
            out.append(clean)
    return out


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
    non_empty = [ln for ln in lines if ln][:10]

    fields = {}
    extractors = {
        "applicant_name": lambda: _extract_name(non_empty, _extract_email(text)),
        "email_id": lambda: _extract_email(text),
        "skills": lambda: _extract_skills(lines),
        "link": lambda: _extract_link(text),
        "work_experience": lambda: _extract_work_experience(text, lines),
        "work_history": lambda: _extract_work_history(lines),
        "education_details": lambda: _extract_education(lines),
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


def _month_index(token, is_end):
    """'Jan 2019' / '03/2019' / '2019' / 'Present' -> absolute month number."""
    token = token.strip().lower()
    today = datetime.date.today()
    if re.match(r"(present|current|till|date|now|ongoing)", token):
        return today.year * 12 + today.month - 1

    year = int(re.search(r"(?:19|20)\d{2}", token).group(0))
    month = None

    word = re.search(r"(" + "|".join(_MONTHS) + r")[a-z]*", token)
    if word:
        month = _MONTHS.index(word.group(1)) + 1
    else:
        num = re.match(r"(\d{1,2})\s*[/.\-]", token)
        if num and 1 <= int(num.group(1)) <= 12:
            month = int(num.group(1))

    if month is None:  # year only
        month = 12 if is_end else 1
    return year * 12 + month - 1


def _extract_experience(text, lines):
    """Total work experience in years (float) or ''."""
    # 1) Resume itself says "5 years of experience"
    for pattern in (EXP_STATED_RE, EXP_LABEL_RE):
        match = pattern.search(text)
        if match:
            years = float(match.group(1))
            if pattern.groups > 1 and match.group(2):
                years += int(match.group(2)) / 12
            if 0 < years <= 50:
                return round(years, 1)

    # 2) Calculate from date ranges inside the Experience section
    section, inside = [], False
    for line in lines:
        if not inside:
            inside = bool(EXP_HEAD_RE.match(line))
            continue
        if EXP_END_RE.match(line):
            break
        section.append(line)

    spans = []
    for match in DATE_RANGE_RE.finditer("\n".join(section)):
        try:
            start = _month_index(match.group(1), False)
            end = _month_index(match.group(2), True)
        except Exception:
            continue
        if end >= start:
            spans.append((start, end))

    if not spans:
        return ""

    # merge overlapping jobs so the same months are not counted twice
    spans.sort()
    merged = [list(spans[0])]
    for start, end in spans[1:]:
        if start <= merged[-1][1] + 1:
            merged[-1][1] = max(merged[-1][1], end)
        else:
            merged.append([start, end])

    months = sum(end - start + 1 for start, end in merged)
    years = round(months / 12, 1)
    return years if 0 < years <= 50 else ""


def _experience_bucket(years):
    """Years (float) -> option of the Work Experience select field."""
    if years >= 10:
        return "10+ years"
    if years >= 5:
        return "5+ years"
    if years >= 4:
        return "4-5 years"
    if years >= 2:
        return "2-4 years"
    return "0-2 years"


def _extract_work_experience(text, lines):
    years = _extract_experience(text, lines)
    if years != "":
        return _experience_bucket(years)
    if re.search(r"\bfresher\b", text, re.IGNORECASE):
        return "Fresher"
    return ""


def _get_resume_text(file_url):
    # File lookup, S3 download and errors are handled in job_applicant_ats_utils.
    # DOCX files are read with _read_docx_in_order below.
    return get_resume_text(file_url, docx_reader=_read_docx_in_order)


def _xml_parse(data):
    try:
        from defusedxml import ElementTree as ET
    except ImportError:
        frappe.throw(
            _("Secure XML parser is not installed. Please install defusedxml.")
        )
    try:
        return ET.fromstring(
            data, forbid_dtd=True, forbid_entities=True, forbid_external=True,
        )
    except ET.ParseError:
        frappe.throw(_("Invalid XML content found in the DOCX file."))
    except Exception:
        frappe.log_error(
            title="DOCX XML Parsing Error",
            message=frappe.get_traceback(),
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

        body = _xml_parse(read(document)).find(W_NS + "body")
        if body is not None:
            _walk_body(body, lines)

        for name in sorted(names):
            if name.startswith(("word/header", "word/footer")) and name.endswith(".xml"):
                _walk_body(_xml_parse(read(name)), lines)

    return "\n".join(lines)


def _extract_email(text):
    match = EMAIL_RE.search(text)
    return match.group(0).lower().rstrip(".") if match else ""


def _extract_name(lines, email=""):
    local = re.sub(r"[^a-z]", "", email.split("@")[0].lower())
    fallback = ""

    for i, line in enumerate(lines[:10]):
        for part in re.split(r"\s*[|•·,–—]\s*|\s{2,}|\s+-\s+|\t", line):
            part = re.sub(r"^\s*(?:full\s+)?name\s*[:\-]\s*", "", part,
                          flags=re.IGNORECASE).strip(" :-")
            if len(part) < 3 or any(
                rx.search(part) for rx in (NAME_SKIP_RE, STRICT_TITLE_RE, TECH_WORDS_RE)
            ):
                continue

            words = part.split()
            if len(words) > 4 or not all(NAME_WORD_RE.fullmatch(w) for w in words):
                continue
            name = " ".join(w.capitalize() if w.isupper() else w for w in words)

            # best match: a word of the name is also in the email
            if any(len(w) >= 3 and w.lower().strip(".") in local for w in words):
                return name
            if not fallback and (len(words) >= 2 or i < 2):
                fallback = name

    return fallback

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
        if STOP_HEAD_RE.match(line) or taken >= 20:
            break
        if line:
            items.append(line)
            taken += 1

    merged = []
    for item in items:
        item = SKILL_LABEL_RE.sub("", item).strip()
        if not item:
            continue
        if merged and re.search(r"(?:\band|&|/)$", merged[-1]):
            merged[-1] += " " + item
        else:
            merged.append(item)

    skills, seen = [], set()
    for chunk in merged:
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
        {"name": row.name, "code": code, "length": length}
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
        sorted_rules = sorted(rules, key=lambda x: len(x["code"]), reverse=True)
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
    "skills": "custom_required_skils",  # <-- VERIFY spelling in Customize Form (Skill Set field)
    "link": "resume_link",  # <-- VERIFY (LinkedIn / Portfolio Link). NOT resume_attachment!
}

DIRECT_FIELDS = (
    "job_title",
    "custom_work_type",
    "applicant_name",
    "email_id",
    "custom_mobile_number",
    "country",
    "resume_attachment",
    "custom_work_experience",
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


@frappe.whitelist()
def get_skill_rows(skills):
    if not (
        frappe.has_permission("Job Applicant", "create")
        or frappe.has_permission("Job Applicant", "write")
    ):
        frappe.throw(_("Not permitted."), frappe.PermissionError)

    names = []
    for skill in skills.split(","):
        skill = skill.strip()
        if not skill:
            continue

        name = frappe.db.get_value("Required Skills", {"skills": skill}, "name")
        if not name:
            doc = frappe.get_doc({"doctype": "Required Skills", "skills": skill})
            doc.insert(ignore_permissions=True)
            name = doc.name

        if name not in names:
            names.append(name)

    return names