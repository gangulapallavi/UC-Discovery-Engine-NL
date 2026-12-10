"""Pick ~20 golden-set items with documented, deterministic criteria (no look at whether the AI was right):
main services only, 8-40 words, cover every platform, positive and negative, explicit and unknown repeat status, alternatives mentioned,
multi-label and needs_review cases, verbatim and paraphrased text. Seeded so the pick is reproducible."""
import json, random, re
from common import SITE_DATA, write_json, now_iso

N = 20
def is_title(t):  # headlines like 'Urban Company – Unlawful Use Of ...' are not real comments to label
    w = [x for x in t.split() if x[:1].isalpha()]
    return sum(x[0].isupper() for x in w) > 0.6 * len(w)
def main():
    # Only main services (InstaHelp and Native products are out of the case) and short, clear comments in the customer's own English words (8-40 words).
    ev = [r for r in json.load(open(SITE_DATA / "evidence.json")) if r.get("ai_labelled") and r.get("core")
          and r.get("category") not in ("instahelp", "native_products") and not re.search(r"insta ?help|daily (day )?small needs|\bmaids?\b|\bnative\b|\bdevices?\b|customers say| vs |\b(bhai|hai|aur|kaam|kya|nahi|nhi|acha|accha|bahut|bhut|dedo|rehte|usse|ache|ayesa|laga|kiya)\b|\.\.\.", r["raw_text"], re.I)
          and r.get("text_kind") == "verbatim" and not r.get("translation_en") and r.get("platform") != "youtube"
          and 8 <= len(re.findall(r"[A-Za-z]{2,}", r["raw_text"])) <= 40 and not is_title(r["raw_text"])]
    rnd = random.Random(20261209)
    rnd.shuffle(ev)
    want = [  # (criterion, predicate, how many)
        ("explicit repeat or non-repeat", lambda r: r["repeat_status"] != "unknown", 5),
        ("alternative provider mentioned", lambda r: r.get("alternatives"), 3),
        ("positive or mixed", lambda r: r["sentiment"] in ("positive", "mixed", "neutral"), 3),
        ("flagged for review / low confidence", lambda r: r.get("needs_review"), 2),
        ("multi-label (2+ secondary themes)", lambda r: len(r.get("secondary_themes") or []) >= 2, 2),
        ("verbatim customer text", lambda r: r.get("text_kind") == "verbatim", 3),
        ("any other platform not yet covered", None, 2),
    ]
    picked, why = [], {}
    for crit, pred, k in want:
        if pred is None:
            have = {r["platform"] for r in picked}
            pool = [r for r in ev if r["platform"] not in have and r not in picked]
        else:
            pool = [r for r in ev if pred(r) and r not in picked]
        for r in pool[:k]:
            picked.append(r); why[r["evidence_id"]] = crit
    for r in ev:
        if len(picked) >= N: break
        if r not in picked: picked.append(r); why[r["evidence_id"]] = "random fill"
    items = [{"item_id": f"G{i+1:02d}", "evidence_id": r["evidence_id"], "platform": r["platform"], "source_url": r["source_url"],
              "text": r["raw_text"], "text_kind": r.get("text_kind"), "selection_reason": why[r["evidence_id"]]} for i, r in enumerate(picked[:N])]
    write_json(SITE_DATA / "golden_set.json", {"built_at": now_iso(), "seed": 20261209, "taxonomy_version": json.load(open(SITE_DATA / "taxonomy.json"))["taxonomy_version"],
               "fields_compared": ["repeat_status", "primary_theme", "secondary_themes", "sentiment", "alternatives"],
               "protocol": "Label every item yourself before revealing AI labels. Labels freeze on submit. The golden set is drawn from the same run that was labelled, so it measures this run, not unseen data.",
               "items": items})
    print("golden items", len(items), {k: list(why.values()).count(k) for k in set(why.values())})

if __name__ == "__main__":
    main()
