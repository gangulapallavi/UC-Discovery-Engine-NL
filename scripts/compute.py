"""Deterministic analysis: merge cleaned items + AI labels, compute every count the site shows, build the
opportunity register. No model is involved here – counts, denominators and scores are reproducible code."""
import collections, json
from common import PROC, SITE_DATA, ROOT, read_json, write_json, now_iso

TAX = json.load(open(SITE_DATA / "taxonomy.json"))
CFG = json.load(open(SITE_DATA / "opportunity_config.json"))
RETURN_POS = {"completed_repeat", "intent_to_return"}
RETURN_NEG = {"explicit_non_repeat", "intent_not_to_return"}

def themes_of(r):
    ts = [r["primary_theme"]] + list(r.get("secondary_themes") or []) if r.get("primary_theme") else []
    return ts + (["emergent:" + r["emergent_theme"]] if r.get("emergent_theme") else [])

INTERNATIONAL = ("australia", "uae", "singapore", "dubai", "saudi")
def enrich(r):
    """Market / core flags and display city. City from the label (explicit in text) wins; otherwise the
    researcher's source metadata is used and marked as such."""
    meta = str(r.get("city_stated") or "").strip()
    r["market"] = "international" if any(k in meta.lower() for k in INTERNATIONAL) else "india"
    if r.get("city", "unknown") != "unknown":
        r["city_display"], r["city_source"] = r["city"], "text"
    elif meta and meta.lower() not in ("india", "not stated", "nan", "none"):
        r["city_display"], r["city_source"] = meta.split(" (")[0], "source_metadata"
    else:
        r["city_display"], r["city_source"] = "unknown", None
    r["core"] = r.get("ai_labelled", False) and r.get("relevant", True) and r["market"] == "india" and r.get("category") not in TAX["core_category_exclusions"]
    return r

def evidence_strength(sup, counter, records):
    """1-5 rating from data. Documented in opportunity_config.anchors.evidence_strength."""
    n = len(sup)
    if n == 0: return None, {}
    srcs = {records[i]["platform"] for i in sup}
    explicit = sum(records[i].get("evidence_type") == "explicit" for i in sup) / n
    verbatim = sum(records[i].get("text_kind", "verbatim") == "verbatim" for i in sup) / n
    counter_ratio = len(counter) / n
    score = 1
    if n >= 5 and len(srcs) >= 1: score = 2
    if n >= 15 and len(srcs) >= 2: score = 3
    if n >= 25 and len(srcs) >= 3 and explicit >= 0.5: score = 4
    if n >= 40 and len(srcs) >= 3 and explicit >= 0.6 and counter_ratio < 0.25: score = 5
    if counter_ratio >= 0.5 and score > 1: score -= 1
    return score, {"n_support": n, "n_sources": len(srcs), "share_explicit": round(explicit, 2), "share_verbatim": round(verbatim, 2), "counter_ratio": round(counter_ratio, 2)}

def bias_weights(records):
    """Re-weight star-rated items so the rating mix matches the population of ALL Play Store ratings (if collected)."""
    hist = read_json(ROOT / "private/context/play_rating_histogram.json")
    if not hist or not hist.get("histogram_1_to_5"): return None
    pop = hist["histogram_1_to_5"]; tot = sum(pop)
    rated = [r for r in records if r.get("rating") in (1, 2, 3, 4, 5, 1.0, 2.0, 3.0, 4.0, 5.0)]
    samp = collections.Counter(int(r["rating"]) for r in rated)
    w = {s: (pop[s - 1] / tot) / (samp[s] / len(rated)) for s in range(1, 6) if samp[s]}
    return {"population_histogram": pop, "sample_histogram": [samp[s] for s in range(1, 6)], "weights": {str(k): round(v, 3) for k, v in w.items()},
            "n_rated": len(rated), "collected_at": hist["collected_at"]}

def main():
    items = read_json(PROC / "clean.json", [])
    labels = read_json(PROC / "labels.json", {})
    corrections = read_json(PROC / "corrections.json", [])
    recs = {}
    for it in items:
        lab = labels.get(it["evidence_id"])
        r = dict(it)
        if lab:
            r.update({k: v for k, v in lab.items() if k not in ("problems",)})
            r["ai_labelled"] = True; r["label_problems"] = lab.get("problems", [])
        else:
            r["ai_labelled"] = False
        recs[r["evidence_id"]] = r
    # Human corrections override AI labels but the original is preserved.
    for c in corrections:
        r = recs.get(c["evidence_id"])
        if not r: continue
        r.setdefault("original_ai", {})
        for f, v in c["human_correction"].items():
            r["original_ai"].setdefault(f, r.get(f)); r[f] = v
        r["validation_status"] = "corrected"; r["correction_notes"] = c.get("reason")
    allr = [enrich(r) for r in recs.values()]
    rel = [r for r in allr if r["core"]]
    C = collections.Counter
    stats = {
        "built_at": now_iso(), "n_items": len(allr), "n_unlabelled": sum(not r["ai_labelled"] for r in allr), "by_platform_labelled": dict(C(r["platform"] for r in allr if r["ai_labelled"])), "n_labelled": sum(r["ai_labelled"] for r in allr), "n_relevant": sum(1 for r in allr if r["ai_labelled"] and r.get("relevant", True)), "n_core": len(rel),
        "core_definition": "AI-labelled, relevant, India market, category not InstaHelp or Native products",
        "excluded_from_core": dict(C("international" if r["market"] != "india" else ("non_core_category:" + str(r.get("category"))) if r.get("category") in TAX["core_category_exclusions"] else "not_relevant_or_unlabelled" for r in allr if not r["core"])),
        "n_needs_review": sum(bool(r.get("needs_review")) for r in rel),
        "n_quote_verified": sum(bool(r.get("quote_verified")) for r in rel),
        "by_platform": dict(C(r["platform"] for r in allr)), "by_source": dict(C(r["source_id"] for r in allr)),
        "by_text_kind": dict(C(r.get("text_kind", "verbatim") for r in allr)),
        "by_month": dict(sorted(C((r["published_at"] or "undated")[:7] for r in allr).items())),
        "undated": sum(1 for r in allr if not r["published_at"]),
        "sentiment": dict(C(r["sentiment"] for r in rel)), "repeat_status": dict(C(r["repeat_status"] for r in rel)),
        "category": dict(C(r["category"] for r in rel)), "city_known": sum(r["city"] != "unknown" for r in rel),
        "city_display": dict(C(r["city_display"] for r in rel)), "city_from_metadata": sum(r["city_source"] == "source_metadata" for r in rel),
        "household_known": sum(r["household_type"] != "unknown" for r in rel), "channel_known": sum(r["acquisition_channel"] != "unknown" for r in rel),
        "primary_theme": dict(C(r["primary_theme"] for r in rel)), "any_theme": dict(C(t for r in rel for t in set(themes_of(r)))),
        "need_trigger": dict(C(t for r in rel for t in r.get("need_trigger") or [])), "alternatives": dict(C(t for r in rel for t in r.get("alternatives") or [])),
        "emergent": dict(C(r["emergent_theme"] for r in rel if r.get("emergent_theme"))),
        "theme_ids": [x["id"] for x in TAX["themes"]] + sorted({"emergent:" + r["emergent_theme"] for r in rel if r.get("emergent_theme")}),
        "theme_by_repeat": {t: dict(C(r["repeat_status"] for r in rel if t in themes_of(r))) for t in [x["id"] for x in TAX["themes"]] + sorted({"emergent:" + r["emergent_theme"] for r in rel if r.get("emergent_theme")})},
        "theme_by_sentiment": {t: dict(C(r["sentiment"] for r in rel if t in themes_of(r))) for t in [x["id"] for x in TAX["themes"]]},
        "theme_by_platform": {t: dict(C(r["platform"] for r in rel if t in themes_of(r))) for t in [x["id"] for x in TAX["themes"]]},
        "category_by_theme": {c: dict(C(t for r in rel if r["category"] == c for t in set(themes_of(r)))) for c in TAX["categories"]},
        "satisfied_non_returners": [r["evidence_id"] for r in rel if r["sentiment"] in ("positive", "mixed") and r["repeat_status"] in RETURN_NEG],
        "bias": bias_weights(rel),
        "multi_label_note": "Items can carry several themes, so theme shares can sum to more than 100%.",
    }
    opps = []
    for o in CFG["opportunities"]:
        sup = [r["evidence_id"] for r in rel if o["theme"] in themes_of(r)]
        counter = [r["evidence_id"] for r in rel if o["theme"] in (r.get("contradicts_themes") or [])]
        es, detail = evidence_strength(sup, counter, recs)
        ratings = dict(o["ratings"]); ratings["evidence_strength"] = es
        w = CFG["weights"]
        scored = {k: v for k, v in ratings.items() if v is not None}
        score = round(sum(w[k] * v / 5 for k, v in scored.items()) * 100, 1) if scored else None
        opps.append({**o, "supporting_ids": sup, "counter_ids": counter, "n_support": len(sup), "n_eligible": len(rel),
                     "source_diversity": dict(C(recs[i]["platform"] for i in sup)),
                     "repeat_mix": dict(C(recs[i]["repeat_status"] for i in sup)), "evidence_detail": detail, "ratings": ratings,
                     "weighted_score": None if o.get("rejected") else score, "dimensions_scored": sorted(scored), "complete": len(scored) == 5})
    # Only AI-labelled items are published to the site. Cleaned-but-unlabelled items are counted in stats.
    write_json(SITE_DATA / "evidence.json", sorted((r for r in allr if r["ai_labelled"]), key=lambda r: (r["published_at"] or "0000"), reverse=True))
    write_json(SITE_DATA / "stats.json", stats)
    write_json(SITE_DATA / "opportunities.json", {"built_at": now_iso(), "config_version": CFG["config_version"], "weights": CFG["weights"], "anchors": CFG["anchors"], "items": opps})
    write_json(SITE_DATA / "run_log.json", read_json(PROC / "run_log.json", []))
    write_json(SITE_DATA / "cleaning_stats.json", read_json(PROC / "cleaning_stats.json", {}))
    write_json(SITE_DATA / "corrections.json", corrections)
    print("records", len(allr), "relevant labelled", len(rel))

if __name__ == "__main__":
    main()
