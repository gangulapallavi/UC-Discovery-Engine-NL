"""Summarise the researcher's own screening survey (Google Form export) WITHOUT personal data.
The name column and timestamps are dropped; only aggregate counts and de-identified free text are published.
This is stated behaviour from a small convenience sample – never a cohort retention rate."""
import collections, re
import pandas as pd
from common import ROOT, SITE_DATA, scrub_pii, write_json, now_iso

SRC = ROOT / "private/user/survey_responses.xlsx"
DROP = ("name", "timestamp")
FREE_TEXT_HINT = ("complete this sentence", "main reason")
RETURN_Q = "did you complete another Urban Company booking within the following 90 days"

def split_multi(v):
    """Google Forms joins checkbox answers with ', '. Re-join fragments that start lowercase (option text containing a comma)."""
    out = []
    for part in v.split(", "):
        if out and (part[:1].islower() or out[-1].count("(") > out[-1].count(")")): out[-1] += ", " + part
        else: out.append(part)
    return out

def short(q): return re.sub(r"\s+", " ", q).strip()

def main():
    df = pd.read_excel(SRC)
    df = df[[c for c in df.columns if not any(d in c.lower() for d in DROP)]]
    df.columns = [short(c) for c in df.columns]
    city_col = next(c for c in df.columns if "city" in c.lower())
    df[city_col] = df[city_col].astype(str).str.strip().str.title().replace({"Bangalore": "Bengaluru", "Gurgaon": "Gurugram"})
    ret_col = next(c for c in df.columns if RETURN_Q.lower() in c.lower())
    questions = []
    for c in df.columns:
        vals = df[c].dropna().astype(str).str.strip()
        multi = vals.str.contains(", ").mean() > 0.3 and vals.str.len().mean() < 200
        free = vals.nunique() > 0.6 * max(1, len(vals))
        q = {"question": c, "n_answered": int(len(vals)), "n_missing": int(len(df) - len(vals))}
        if free and not multi:
            q["type"] = "free_text"; q["answers"] = sorted({scrub_pii(v)[0] for v in vals})
        else:
            cnt = collections.Counter()
            for v in vals:
                for part in (split_multi(v) if multi else [v]): cnt[part.strip()] += 1
            q["type"] = "multi_select" if multi else "single_select"; q["counts"] = dict(cnt.most_common())
            if c != ret_col and vals.nunique() <= 40:
                q["by_return_status"] = {}
                for k, g in df.groupby(ret_col):
                    cc = collections.Counter()
                    for v in g[c].dropna().astype(str).str.strip():
                        for part in (split_multi(v) if multi else [v]): cc[part.strip()] += 1
                    q["by_return_status"][str(k)] = {"n": int(len(g)), "counts": dict(cc.most_common())}
        questions.append(q)
    write_json(SITE_DATA / "survey.json", {"source_id": "S20_SURVEY", "label": "Researcher screening survey (Google Form)", "n_responses": int(len(df)),
               "built_at": now_iso(), "privacy": "Names and timestamps removed; aggregate counts only.",
               "caveat": "Small convenience sample, self-reported. Use to shape interviews and hypotheses, not to estimate the 90-day rate.",
               "return_question": ret_col, "questions": questions})
    print("survey questions", len(questions), "responses", len(df))

if __name__ == "__main__":
    main()
