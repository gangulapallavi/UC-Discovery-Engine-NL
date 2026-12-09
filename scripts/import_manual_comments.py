"""Import public comments the researcher copied by hand (YouTube, Instagram, X, LinkedIn, Google Maps ...).
Input: a CSV in the shape of templates/manual_comments_template.csv. Optional extra columns:
  age            e.g. "2 months ago" (YouTube style) when no exact date is shown -> approximate date
  translation_en English translation when the comment is not in English (the original stays as the text)
  context        what the post or video was about (no channel or person names)
Names and @handles must already be removed; the cleaner also redacts names, phones and emails.
Usage: python import_manual_comments.py private/user/youtube_handcopied.csv --source-id S08_YOUTUBE_MANUAL --platform youtube
"""
import argparse, csv, datetime, hashlib, re
from common import RAW, write_json, now_iso

UNITS = {"day": 1, "week": 7, "month": 30, "year": 365}
def from_age(age, today):
    m = re.match(r"\s*(\d+)\s+(day|week|month|year)s?\s+ago", age or "", re.I)
    if not m: return None
    # YouTube rounds ages down ("1 year ago" = 12-23 months), so this is the LATEST possible date.
    return (today - datetime.timedelta(days=int(m.group(1)) * UNITS[m.group(2).lower()])).isoformat()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("path"); ap.add_argument("--source-id", required=True); ap.add_argument("--platform", required=True)
    ap.add_argument("--label", default="Comments copied by hand by the researcher"); ap.add_argument("--copied-on", default=datetime.date.today().isoformat())
    a = ap.parse_args()
    today = datetime.date.fromisoformat(a.copied_on)
    items, rejected = [], []
    for i, row in enumerate(csv.DictReader(open(a.path, encoding="utf-8")), start=2):
        t = (row.get("comment") or "").strip()
        if not t: rejected.append({"row": i, "reason": "missing text"}); continue
        if re.search(r"(^|\s)@\w", t): rejected.append({"row": i, "reason": "contains an @handle; remove it first"}); continue
        date = (row.get("date") or "").strip() or from_age(row.get("age"), today)
        items.append({"native_id": hashlib.sha1(t.encode()).hexdigest()[:12], "text": t, "rating": float(row["rating"]) if (row.get("rating") or "").strip() else None,
                      "published_at": date or None, "date_note": f"approximate: shown as '{row['age'].strip()}' on {a.copied_on}" if (row.get("age") or "").strip() and not (row.get("date") or "").strip() else None,
                      "url": (row.get("url") or "").strip() or None, "translation_en": (row.get("translation_en") or "").strip() or None,
                      "video_title": (row.get("context") or "").strip() or None, "text_kind": (row.get("text_kind") or "verbatim").strip()})
    write_json(RAW / f"manual_{a.source_id}.json", {"source_id": a.source_id, "platform": a.platform, "url": None, "label": a.label,
               "access_method": "copied by hand from public pages by the researcher (no login, names and handles removed)", "collected_at": now_iso(), "items": items, "rejected_rows": rejected})
    print(f"imported {len(items)}, rejected {len(rejected)}")

if __name__ == "__main__":
    main()
