"""Round 2 test set: 20 short, clear comments, picked on the TEXT ONLY (never on the AI's answers or on whether it was right).
Rules: main services only (no InstaHelp / Native), the customer's own English words, 6-25 words, at most 2 sentences,
not a headline, not in round 1, has a star rating. Then 4 comments per star (1 to 5) so happy and unhappy are mixed.
Seeded so anyone can re-run it and get the same 20. Round 1 is kept in golden_round1.json as the 'before' score."""
import json, random, re, sys
from common import SITE_DATA, write_json, now_iso
from select_golden import is_title

SEED, PER_STAR = 20261211, 4
BAD = re.compile(r"insta ?help|daily (day )?small needs|\bmaids?\b|\bnative\b|\bdevices?\b|customers say| vs |\.\.\.|\b(bhai|hai|aur|kaam|kya|nahi|nhi|acha|accha|bahut|bhut|dedo|rehte|usse|ache|ayesa|laga|kiya|h|bhi|ko|se)\b", re.I)

def main():
    r1_path = SITE_DATA / "golden_round1.json"
    if not r1_path.exists(): sys.exit("save round 1 first (golden_round1.json)")
    r1 = {i["evidence_id"] for i in json.load(open(r1_path))["items"]}
    ev = [r for r in json.load(open(SITE_DATA / "evidence.json"))
          if r.get("ai_labelled") and r.get("core") and r.get("category") not in ("instahelp", "native_products")
          and r["evidence_id"] not in r1 and r.get("text_kind") == "verbatim" and not r.get("translation_en")
          and r.get("rating") in (1, 2, 3, 4, 5) and not BAD.search(r["raw_text"]) and not is_title(r["raw_text"])
          and 6 <= len(re.findall(r"[A-Za-z]{2,}", r["raw_text"])) <= 25
          and len([s for s in re.split(r"[.!?]+", r["raw_text"]) if s.strip()]) <= 2]
    ev.sort(key=lambda r: r["evidence_id"]); random.Random(SEED).shuffle(ev)
    picked = []
    for star in (1, 2, 3, 4, 5):
        picked += [r for r in ev if r["rating"] == star][:PER_STAR]
    random.Random(SEED).shuffle(picked)
    items = [{"item_id": f"R2-{i+1:02d}", "evidence_id": r["evidence_id"], "platform": r["platform"], "source_url": r["source_url"],
              "text": r["raw_text"], "text_kind": r["text_kind"], "selection_reason": f"short and clear, {int(r['rating'])} star"} for i, r in enumerate(picked)]
    write_json(SITE_DATA / "golden_set.json", {"round": 2, "built_at": now_iso(), "seed": SEED,
               "taxonomy_version": json.load(open(SITE_DATA / "taxonomy.json"))["taxonomy_version"],
               "fields_compared": ["repeat_status", "primary_theme", "secondary_themes", "sentiment", "alternatives"],
               "selection": __doc__.strip(), "pool_size": len(ev),
               "protocol": "Picked on the text only and locked before anyone compared answers. Label every item yourself before seeing the AI's labels.",
               "items": items})
    print("pool", len(ev), "picked", len(items))

if __name__ == "__main__":
    main()
