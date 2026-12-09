"""Normalise raw collections into the evidence schema: date window, relevance, min length, PII scrub, exact and
near-duplicate removal. Every exclusion is logged with a reason so counts in the source register are reproducible."""
import argparse, collections, datetime, glob, json, re
from common import RAW, PROC, read_json, blank_record, norm_text, scrub_pii, stable_id, shingles, jaccard, write_json, now_iso

UC = re.compile(r"urban\s*company|urbanclap|urban\s*clap|\buc\b", re.I)

def load_raw():
    for path in sorted(glob.glob(str(RAW / "*.json"))):
        blob = json.load(open(path))
        for it in blob["items"]:
            yield blob, it

# Items removed by a person after reading them (e.g. hate speech). Ids and reasons only, no text.
REMOVED = read_json(PROC / "removed_items.json", {})

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--months", type=int, default=18)
    ap.add_argument("--min-words", type=int, default=6)
    args = ap.parse_args()
    cutoff = (datetime.datetime.now() - datetime.timedelta(days=30 * args.months)).date().isoformat()
    kept, excl = [], []
    stats = collections.defaultdict(lambda: collections.Counter())
    seen_exact, sh_index = {}, []
    for blob, it in load_raw():
        sid = blob["source_id"]; plat = it.get("platform_detail") or blob["platform"]; curated = blob["platform"] == "researcher_dataset"
        stats[sid]["raw_count"] += 1
        text = norm_text(it.get("text", ""))
        reason = None
        pub = (it.get("published_at") or "")[:10] or None
        if not text: reason = "empty"
        elif pub and pub < cutoff: reason = "outside_window"
        elif len(text.split()) < args.min_words: reason = "too_short_low_information"
        elif not curated and plat in ("reddit", "forum") and not UC.search(text) and not it.get("parent"): reason = "not_about_uc"
        if not reason:
            key = re.sub(r"[^a-z0-9]", "", text.lower())
            if key in seen_exact: reason = "exact_duplicate"; stats[sid]["duplicate_count"] += 1
        if not reason:
            sh = shingles(text)
            if len(sh) > 4:
                for other_id, osh in sh_index:
                    if jaccard(sh, osh) >= 0.8:
                        reason = f"near_duplicate_of:{other_id}"; stats[sid]["duplicate_count"] += 1; break
        eid = stable_id(plat, it["native_id"])
        if not reason and eid in REMOVED: reason = "removed_harmful_content"
        if reason:
            if not reason.endswith("duplicate") and not reason.startswith("near_dup"): stats[sid]["other_exclusions"] += 1
            excl.append({"evidence_id": eid, "source_id": sid, "reason": reason, "published_at": pub})
            continue
        seen_exact[re.sub(r"[^a-z0-9]", "", text.lower())] = eid
        if len(shingles(text)) > 4: sh_index.append((eid, shingles(text)))
        clean, n_red = scrub_pii(text)
        r = blank_record()
        r.update(evidence_id=eid, source_id=sid, platform=plat, source_url=it.get("url") or blob.get("url"), raw_text=clean,
                 rating=it.get("rating"), published_at=pub, collected_at=blob["collected_at"][:10],
                 pii_redactions=n_red, undated=pub is None, context=it.get("subreddit") or it.get("video_title") or it.get("source_label"),
                 text_kind=it.get("text_kind", "verbatim"), prior_theme=it.get("prior_theme"), prior_sentiment=it.get("prior_sentiment"),
                 service_stated=it.get("service_stated"), city_stated=it.get("city_stated"),
                 translation_en=scrub_pii(it["translation_en"])[0] if it.get("translation_en") else None, date_note=it.get("date_note"))
        kept.append(r)
        stats[sid]["eligible_count"] += 1
    write_json(PROC / "clean.json", kept)
    write_json(PROC / "exclusions.json", excl)
    write_json(PROC / "cleaning_stats.json", {"run_at": now_iso(), "window_start": cutoff, "per_source": {k: dict(v) for k, v in stats.items()},
               "exclusion_reasons": dict(collections.Counter(e["reason"].split(":")[0] for e in excl))})
    print("kept", len(kept), "excluded", len(excl))

if __name__ == "__main__":
    main()
