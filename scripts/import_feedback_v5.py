"""Adapter for the researcher's 'Urban_Company_Feedback_Dataset-v5.xlsx' (sheet 'Raw data').
- Rows with 'Raw text' are stored as verbatim evidence; rows with only 'Summary (paraphrased)' are stored as
  paraphrase evidence (text_kind='paraphrase') – they can be themed but never quoted as customer words.
- 'Context / aggregate', investor, news and company rows go to business context, not customer evidence.
- The researcher's own theme tags are kept as 'prior_theme' for comparison (they are NOT a blind golden set)."""
import hashlib, re, sys
import pandas as pd
from common import RAW, ROOT, SITE_DATA, write_json, now_iso

SRC = ROOT / "private/user/Urban_Company_Feedback_Dataset-v5.xlsx"
CONTEXT_TYPES = {"Aggregate stat", "Investor", "News / social", "Company statement", "Analyst summary", "Legal explainer", "News (partner side)", "Government portal"}

def platform_of(source: str) -> str:
    s = source.lower()
    for k, v in (("trustpilot", "trustpilot"), ("reddit", "reddit"), ("mouthshut", "mouthshut"), ("consumercomplaints", "complaint_forum"),
                 ("voxya", "complaint_forum"), ("pissedconsumer", "complaint_forum"), ("consumer helpline", "complaint_forum"), ("justdial", "justdial"),
                 ("quora", "quora"), ("youtube", "youtube"), ("app store", "app_store"), ("appstore", "app_store"), ("google play", "google_play"),
                 ("urbancompany.com", "uc_company_hosted"), ("facebook", "social"), ("instagram", "social"), ("x / twitter", "social")):
        if k in s: return v
    return "other"

def main():
    df = pd.read_excel(SRC, sheet_name="Raw data")
    items, context = [], []
    for _, r in df.iterrows():
        raw = r.get("Raw text"); summ = r.get("Summary (paraphrased)")
        has_raw = isinstance(raw, str) and raw.strip()
        d = pd.to_datetime(r["Date"], errors="coerce")
        rec = {"native_id": f"v5-{int(r['#'])}", "text": (raw if has_raw else summ or "").strip(), "text_kind": "verbatim" if has_raw else "paraphrase",
               "rating": None if pd.isna(r["Rating (1-5)"]) else float(r["Rating (1-5)"]), "published_at": None if pd.isna(d) else d.date().isoformat(),
               "date_note": None if not pd.isna(d) else str(r["Date"]), "url": r["URL"] if isinstance(r["URL"], str) else None,
               "source_label": re.sub(r"@[\w.]+", "@[handle]", str(r["Source"])), "platform_detail": platform_of(str(r["Source"])), "service_stated": r["Service"],
               "city_stated": r["City / Region"], "prior_sentiment": r["Sentiment"], "prior_theme": r["Theme group"]}
        if r["Type"] in CONTEXT_TYPES or r["Theme group"] == "Context / aggregate":
            context.append(rec)
        else:
            items.append(rec)
    write_json(RAW / "user_S10_V5.json", {"source_id": "S10_RESEARCHER_V5", "platform": "researcher_dataset", "url": None,
               "access_method": "Researcher-compiled public feedback sheet (v5), manually collected from public pages", "collected_at": now_iso(), "items": items})
    write_json(SITE_DATA / "business_context.json", {"collected_at": now_iso(), "items": context})
    print("customer items", len(items), "verbatim", sum(i["text_kind"] == "verbatim" for i in items), "context", len(context))

if __name__ == "__main__":
    main()
