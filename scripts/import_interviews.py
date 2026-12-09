"""Import REAL, consented customer interviews into data/interviews.json.

Usage: python scripts/import_interviews.py private/interviews.csv
Fill templates/interviews_template.csv (one row per quote; several rows can share an interview_id).
Rules: consent must be "yes"; quote must be the customer's own words; names, phones, emails and the
private name list are removed; respondent names are never read or published. Simulated material must not be imported.
"""
import csv, json, sys, datetime
from collections import Counter
from common import scrub_pii, SITE_DATA

ALLOWED_RETURN = {"yes_same", "yes_different", "yes", "no", "not_yet", "unsure"}
FIELDS = ["interview_id", "date", "returned_90d", "bookings_band", "anchor_category", "next_need", "who_did_next_job", "kept_pro_details", "themes", "quote", "researcher_note"]

def load(path):
    items, rejected = [], []
    with open(path, newline="", encoding="utf-8-sig") as f:
        for i, row in enumerate(csv.DictReader(f), start=2):
            row = {k.strip().lower(): (v or "").strip() for k, v in row.items() if k}
            if row.get("consent", "").lower() != "yes":
                rejected.append([i, "no recorded consent"]); continue
            q = row.get("quote", "")
            if len(q.split()) < 3 or q.startswith("("):
                rejected.append([i, "no customer quote"]); continue
            if "simulat" in (row.get("researcher_note", "") + q).lower():
                rejected.append([i, "marked as simulated"]); continue
            rec = {k: row.get(k, "") for k in FIELDS}
            rec["returned_90d"] = rec["returned_90d"].lower().replace(" ", "_")
            if rec["returned_90d"] not in ALLOWED_RETURN: rec["returned_90d"] = "unsure"
            rec["quote"], n1 = scrub_pii(q)
            rec["researcher_note"], n2 = scrub_pii(rec["researcher_note"])
            rec["themes"] = [t.strip() for t in rec["themes"].replace(",", ";").split(";") if t.strip()]
            rec["redactions"] = n1 + n2
            items.append(rec)
    return items, rejected

def main(path):
    items, rejected = load(path)
    ids = sorted({r["interview_id"] for r in items})
    out = {
        "status": "real" if items else "none_yet",
        "built_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "n_interviews": len(ids), "n_quotes": len(items),
        "returned_90d": dict(Counter(next(r["returned_90d"] for r in items if r["interview_id"] == i) for i in ids)),
        "themes": dict(Counter(t for r in items for t in r["themes"])),
        "rejected_rows": rejected, "items": items,
    }
    (SITE_DATA / "interviews.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
    print(f"{len(ids)} interviews, {len(items)} quotes kept, {len(rejected)} rows rejected")

if __name__ == "__main__":
    main(sys.argv[1])
