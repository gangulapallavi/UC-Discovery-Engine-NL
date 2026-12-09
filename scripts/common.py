"""Shared helpers: schema, IDs, PII scrubbing, near-duplicate detection."""
import hashlib, json, re, datetime, pathlib, unicodedata

ROOT = pathlib.Path(__file__).resolve().parent.parent
PRIVATE = ROOT / "private"          # gitignored: raw pulls, researcher files, redaction list
RAW = PRIVATE / "raw"
PROC = ROOT / "pipeline" / "processed"
SITE_DATA = ROOT / "data"           # what the GitHub Pages site reads
RAW.mkdir(parents=True, exist_ok=True); (PRIVATE / "context").mkdir(parents=True, exist_ok=True)

SCHEMA_FIELDS = [
    "evidence_id", "source_id", "platform", "source_url", "raw_text", "rating", "published_at", "collected_at",
    "category", "city", "household_type", "acquisition_channel", "journey_stage", "sentiment",
    "repeat_status", "repeat_window_days", "expectations", "need_trigger", "barriers", "alternatives",
    "unmet_needs", "primary_theme", "secondary_themes", "emergent_theme", "contradicts_themes", "supporting_quote",
    "quote_verified", "interpretation", "evidence_type", "confidence", "needs_review", "model_version",
    "prompt_version", "validation_status", "correction_notes",
]
LIST_FIELDS = {"expectations", "need_trigger", "barriers", "alternatives", "unmet_needs", "secondary_themes", "contradicts_themes"}

def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()

def norm_text(t: str) -> str:
    t = unicodedata.normalize("NFKC", t or "")
    t = re.sub(r"\s+", " ", t).strip()
    return t

PHONE = re.compile(r"(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)")
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
ORDER = re.compile(r"\b(?:[Oo]rder|[Bb]ooking|[Tt]icket)\s*(?:[Ii][Dd]|[Nn]o\.?|[Nn]umber)?\s*[:#]?\s*(?=[A-Za-z0-9]*\d)[A-Za-z0-9]{6,}\b")
USER_MENTION = re.compile(r"(?<!\w)u/[\w-]{3,}")

LEAD_NAME_RATING = re.compile(r"^[A-Z][\w.]*(?: [A-Za-z][\w.]*){0,3} \(\d(?:\.\d)?\):\s*")      # Justdial "Name (1.0): "
LEAD_NAME_DATE = re.compile(r"^[A-Z][\w.]*(?: [A-Za-z][\w.]*){0,3} on [A-Z][a-z]{2} \d{1,2}, \d{4}\.\s*")  # forum "Name on Apr 5, 2026."
HONORIFIC = re.compile(r"\b(?:Mr|Mrs|Ms|Dr)\.?\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?")
SELF_NAME = re.compile(r"\bI \(([A-Z][a-z]+(?: [A-Z][a-z]+){0,3})\)")
_EXTRA = None

def _extra_terms():
    """Private list of person names found during manual review (data/user/redact_terms.txt, never published)."""
    global _EXTRA
    if _EXTRA is None:
        f = PRIVATE / "user" / "redact_terms.txt"
        _EXTRA = [l.strip() for l in f.read_text().splitlines() if l.strip() and not l.startswith("#")] if f.exists() else []
    return _EXTRA

def scrub_pii(t: str):
    """Returns (clean_text, n_redactions). Redaction markers are kept so quotes stay verifiable on the stored text."""
    n = 0
    for pat, rep in ((LEAD_NAME_RATING, ""), (LEAD_NAME_DATE, ""), (SELF_NAME, "I"), (HONORIFIC, "[name]")):
        t, k = pat.subn(rep, t); n += k
    for term in _extra_terms():
        if term in t: t = t.replace(term, "[name]"); n += 1
    for pat, rep in ((EMAIL, "[email]"), (PHONE, "[phone]"), (ORDER, "[booking-id]"), (USER_MENTION, "[user]")):
        t, k = pat.subn(rep, t)
        n += k
    return t, n

def stable_id(platform: str, native_id: str) -> str:
    return "E" + hashlib.sha1(f"{platform}|{native_id}".encode()).hexdigest()[:8].upper()

def shingles(t: str, k=5):
    w = re.findall(r"[a-z0-9]+", t.lower())
    return {" ".join(w[i:i + k]) for i in range(max(1, len(w) - k + 1))}

def jaccard(a, b):
    return len(a & b) / len(a | b) if a and b else 0.0

def blank_record():
    r = {f: None for f in SCHEMA_FIELDS}
    for f in LIST_FIELDS:
        r[f] = []
    r.update(category="unknown", city="unknown", household_type="unknown", acquisition_channel="unknown",
             repeat_status="unknown", sentiment="unknown", journey_stage="unknown", evidence_type="unknown",
             validation_status="unreviewed", quote_verified=False, needs_review=False)
    return r

def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1))

def read_json(path, default=None):
    return json.loads(path.read_text()) if path.exists() else default
