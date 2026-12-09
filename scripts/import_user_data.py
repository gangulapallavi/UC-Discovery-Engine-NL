"""Import a CSV / XLSX / JSON file of feedback the researcher already holds into data/raw/ with column-alias mapping.
Usage: python import_user_data.py path/to/file.xlsx --source-id S10_USER --platform user_research --label "My survey"
Rows without text are rejected and listed with a reason."""
import argparse, hashlib, json, pathlib
import pandas as pd
from common import RAW, write_json, now_iso

ALIASES = {
    "text": ["text", "review", "content", "comment", "feedback", "body", "raw_text", "response", "answer", "quote"],
    "rating": ["rating", "score", "stars", "star"],
    "published_at": ["published_at", "date", "at", "created", "created_at", "timestamp", "review_date"],
    "url": ["url", "link", "source_url", "permalink"],
    "native_id": ["id", "review_id", "reviewid", "evidence_id"],
    "platform": ["platform", "source", "channel"],
}

def pick(cols, names):
    low = {c.lower().strip(): c for c in cols}
    return next((low[n] for n in names if n in low), None)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("path"); ap.add_argument("--source-id", required=True); ap.add_argument("--platform", default="user_research")
    ap.add_argument("--label", default=""); ap.add_argument("--url", default=None)
    a = ap.parse_args()
    p = pathlib.Path(a.path)
    df = pd.read_excel(p) if p.suffix.lower() in (".xlsx", ".xls") else pd.read_json(p) if p.suffix.lower() == ".json" else pd.read_csv(p)
    m = {k: pick(df.columns, v) for k, v in ALIASES.items()}
    if not m["text"]: raise SystemExit(f"No text column found. Columns: {list(df.columns)}")
    items, rejected = [], []
    for i, row in df.iterrows():
        t = row[m["text"]]
        if not isinstance(t, str) or not t.strip():
            rejected.append({"row": int(i) + 2, "reason": "missing text"}); continue
        nid = str(row[m["native_id"]]) if m["native_id"] else hashlib.sha1(t.encode()).hexdigest()[:12]
        pub = row[m["published_at"]] if m["published_at"] else None
        pub = None if pub is None or (isinstance(pub, float) and pub != pub) else pd.to_datetime(pub, errors="coerce")
        items.append({"native_id": nid, "text": t.strip(), "rating": (None if not m["rating"] or pd.isna(row[m["rating"]]) else float(row[m["rating"]])),
                      "published_at": None if pub is None or pd.isna(pub) else pub.isoformat(),
                      "url": row[m["url"]] if m["url"] and isinstance(row[m["url"]], str) else None})
    write_json(RAW / f"user_{a.source_id}.json", {"source_id": a.source_id, "platform": a.platform, "url": a.url, "label": a.label,
               "access_method": f"researcher-supplied file {p.name}", "collected_at": now_iso(), "items": items, "rejected_rows": rejected})
    print(f"imported {len(items)} rows, rejected {len(rejected)}; mapping={m}")

if __name__ == "__main__":
    main()
