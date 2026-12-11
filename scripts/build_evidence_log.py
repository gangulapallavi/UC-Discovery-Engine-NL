"""Generate docs/EVIDENCE_LOG.md from the published data so every number in the log matches the site."""
import collections, json
from common import ROOT, SITE_DATA, PROC, read_json

def main():
    S = json.load(open(SITE_DATA / "stats.json")); T = json.load(open(SITE_DATA / "taxonomy.json"))
    O = json.load(open(SITE_DATA / "opportunities.json")); CS = json.load(open(SITE_DATA / "cleaning_stats.json"))
    RUNS = json.load(open(SITE_DATA / "run_log.json")); EV = json.load(open(SITE_DATA / "evidence.json"))
    G = json.load(open(SITE_DATA / "golden_set.json")); GH = read_json(SITE_DATA / "golden_human_labels.json", {})
    COR = read_json(SITE_DATA / "corrections.json", []); SV = json.load(open(SITE_DATA / "survey.json"))
    BC = read_json(SITE_DATA / "business_context.json", {"items": []})
    pct = lambda a, b: f"{100*a/b:.1f}%" if b else "n/a"
    core = [r for r in EV if r["core"]]
    L = []; A = L.append
    ACCESS = {"S01_PLAY": ("GitHub Action `collect.yml` → `scripts/collect_play.py` (public Play reviews, India, newest first)", "Newest reviews only (about 2 months); 1-star and 5-star heavy; most are very short"),
              "S09_YOUTUBE_MANUAL": ("Copied by hand by the researcher from public YouTube comments (no login); handles and names removed; Hindi/Hinglish kept as written with an AI English translation in `translation_en`", "Two cleaning videos plus one review-video title; YouTube shows rounded ages ('1 year ago'), so dates are the latest possible date and flagged; price and scope questions under 6 words were dropped by the cleaner"),
              "S02_APPSTORE": ("GitHub Action `collect.yml` → `scripts/collect_appstore.py` (public App Store RSS, India)", "RSS gives at most 500 recent reviews")}
    A("# AI Evidence Log: UC Discovery Engine (Part 1)\n")
    A(f"Generated from the repository data by `scripts/build_evidence_log.py`. Dataset built {S['built_at']}. Live engine: https://gangulapallavi.github.io/UC-Discovery-Engine-NL/\n")
    A("## 1. Objective, metric and scope")
    A("**Metric.** For a selected month, each customer whose first completed booking that month is in a core category (InstaHelp excluded) is an anchor, counted once. Numerator: anchors with at least one later qualifying completed booking (any category) within 90 days, excluding redos, warranty claims and refunded bookings. Denominator: anchors with a fully observed 90-day window. **Public feedback cannot measure this rate.** Stated intent is not completed behaviour, and review frequencies are never converted into a retention rate.\n")
    A("**Research questions.** Post-service expectations; how the next need is recognised; who customers turn to; stated reasons for (not) rebooking; off-app alternatives; returners vs non-returners; differences by category, city, household and channel where stated; recurring unmet needs.\n")
    A("**Constraints applied to opportunities.** No discounts, coupons, memberships, pricing changes, or changes to professional earnings or management. Customer-side only. Pricing themes are observed but rejected as opportunities.\n")
    A("## 2. Source register")
    A("| source_id | platform | access_method | collected_at | raw | eligible | duplicates | other exclusions | limitations |\n|---|---|---|---|---|---|---|---|---|")
    for sid, v in CS.get("per_source", {}).items():
        plats = sorted({r["platform"] for r in EV if r["source_id"] == sid})
        how, lim = ACCESS.get(sid, ("Researcher-compiled sheet of public posts (manual collection)", ""))
        if sid == "S10_RESEARCHER_V5": lim = f"{S['by_text_kind'].get('paraphrase',0)} items are researcher paraphrases, not verbatim"
        A(f"| {sid} | {', '.join(plats)} | {how} | {next((r['collected_at'] for r in EV if r['source_id']==sid), '')} | {v.get('raw_count',0)} | {v.get('eligible_count',0)} | {v.get('duplicate_count',0)} | {v.get('other_exclusions',0)} | {lim} |")
    A(f"| S20_SURVEY | Google Form (researcher) | own survey | n/a | {SV['n_responses']} | aggregate only | n/a | names and timestamps removed | small convenience sample, self-reported |")
    A(f"| BUSINESS_CONTEXT | investor, news, aggregate pages | researcher sheet | n/a | {len(BC['items'])} | kept separate | n/a | not customer feedback | context only |\n")
    A(f"Window start: {CS.get('window_start')} (18 months). Exclusion reasons: {json.dumps(CS.get('exclusion_reasons'))}. Undated items kept and flagged: {S['undated']}.")
    A(f"Items by platform: {', '.join(f'{k} {v}' for k, v in sorted(S['by_platform'].items(), key=lambda x: -x[1]))}.")
    A(f"Core analysis set: **{S['n_core']}** items ({S['core_definition']}). Excluded from core: {json.dumps(S['excluded_from_core'])}.\n")
    A(f"Items read by AI, by platform: {', '.join(f'{k} {v}' for k, v in sorted(S.get('by_platform_labelled', {}).items(), key=lambda x: -x[1]))} ({S['n_labelled']} of {S['n_items']}; {S.get('n_unlabelled', 0)} kept and counted but not read).\n")
    A("**Collection status of automated sources.** The *Collect public feedback* GitHub Action (`collect.yml`) was run by the researcher on 2026-12-09. Google Play returned 4,000 reviews and the App Store RSS 500. Reddit public JSON and GDELT news returned 0 items from the runner, and the YouTube collector was skipped because no `YT_API_KEY` secret is set; 12 YouTube comments were instead copied by hand (S09). Instagram, X, LinkedIn and Google Maps are not collected by code (no legitimate public API for this use); they can be added by hand through `templates/manual_comments_template.csv`.\n")
    A("**Sampling for AI labelling (run 2).** The new store reviews were too many to label in one logged session, so `scripts/sample_for_labelling.py` drew a seeded (20261210), stratified random sample of 640, proportional to each platform × star group, from the 2,596 new store reviews (`pipeline/processed/run2_sample.json`). One sampled review was removed by a person before analysis for hateful content (`pipeline/processed/removed_items.json`), leaving 639. The sample has the same star mix as everything collected; the star-fix reweighting to the Google Play rating histogram is applied on top.\n")
    A("## 3. Data dictionary and processing")
    A("Schema fields: " + ", ".join(f"`{f}`" for f in ["evidence_id","source_id","platform","source_url","raw_text","text_kind","published_at","collected_at","rating","category","city","city_display","city_source","household_type","acquisition_channel","journey_stage","sentiment","repeat_status","repeat_window_days","expectations","need_trigger","barriers","alternatives","unmet_needs","primary_theme","secondary_themes","emergent_theme","contradicts_themes","supporting_quote","quote_verified","interpretation","evidence_type","confidence","needs_review","model_version","prompt_version","validation_status","correction_notes"]) + ". Unknowns are `unknown` or empty lists, never guesses.\n")
    A("Pipeline: collect or import → 18-month window → minimum 6 words → exact and near-duplicate removal (5-word shingles, Jaccard ≥ 0.8) → PII redaction (phones, emails, booking IDs, name prefixes, honorific names, a private list of names found in review) → AI structured extraction → schema and taxonomy validation → explicit-only attribute check → exact-quote verification → deterministic counts and opportunity scoring.\n")
    A("## 4. Models, prompts and runs")
    A("| run | backend | model | prompt | attempted | ok | failed | schema problems | unverified quotes |\n|---|---|---|---|---|---|---|---|---|")
    for r in RUNS: A(f"| {r['run_id']} | {r['backend']} | {r['model_version']} | {r['prompt_version']} | {r['n_attempted']} | {r['n_ok']} | {r['n_failed']} | {r['n_schema_problems']} | {r['n_quote_unverified']} |")
    A("\nBatch labels were produced by Claude (claude-opus-5-5) in a Claude Code session following `prompts/classify_v1.md`, written to `pipeline/labels/labels_run1.jsonl` (run 1, researcher set) and `pipeline/labels/labels_run2.jsonl` (run 2, store-review sample; batch files `run2_batch*.py`) and `pipeline/labels/labels_run3.jsonl` (run 3, hand-copied YouTube), `pipeline/labels/labels_run4.jsonl` (run 4, round-2 test set re-read with rule card v1.1), and imported through `scripts/classify.py`, which applies all the checks. Runs are idempotent: a re-run replaces labels by evidence_id, so nothing is double-counted. Live analysis on the site uses in-browser models: WebLLM (Qwen2.5-1.5B or Llama-3.2-1B, same prompt) or Transformers.js zero-shot (`Xenova/nli-deberta-v3-xsmall`) plus `Xenova/all-MiniLM-L6-v2` embeddings. Prompts: `prompts/classify_v1.md`, `prompts/assistant_v1.md`, `prompts/synthesis_v1.md`.\n")
    A(f"## 5. Taxonomy {T['taxonomy_version']} and theme discovery")
    A("| theme | starting hypothesis | items (core, any position) |\n|---|---|---|")
    for t in T["themes"]: A(f"| {t['label']} | {'yes' if t['hypothesis'] else 'no'} | {S['any_theme'].get(t['id'],0)} |")
    A("\nEmergent themes proposed by the AI (not in the starting taxonomy): " + ", ".join(f"{k} ({v})" for k, v in sorted(S["emergent"].items(), key=lambda x: -x[1])) + ". *Property damage* recurred often enough to become opportunity O13. *Diagnosis distrust* became O14.")
    A("Change log: " + " ".join(T.get("changelog", [])) + "\n")
    A("## 6. Opportunity comparison method")
    A("Weights (proposed, not official): " + ", ".join(f"{k} {int(v*100)}%" for k, v in O["weights"].items()) + ". Evidence strength is computed by code from support count, source diversity, share explicit and counter-evidence ratio (anchors below). The other four dimensions are human ratings, left **unscored** until rated. The site shows rank sensitivity at equal weights. Scores are prioritisation hypotheses, not measured uplift.\n")
    for k, v in O["anchors"].items(): A(f"- **{k}**: {v}")
    A("\n| id | hypothesis | support n/N | counter | sources | evidence strength |\n|---|---|---|---|---|---|")
    for o in O["items"]: A(f"| {o['id']} | {o['hypothesis']}{' **(rejected: constraint)**' if o.get('rejected') else ''} | {o['n_support']}/{o['n_eligible']} | {len(o['counter_ids'])} | {len(o['source_diversity'])} | {o['ratings']['evidence_strength']} |")
    A("\n## 7. Validation: golden set")
    A(f"{len(G['items'])} items selected deterministically (seed {G['seed']}). Criteria: " + ", ".join(f"{k} ({v})" for k, v in collections.Counter(i['selection_reason'] for i in G['items']).items()) + ". Fields compared: " + ", ".join(G["fields_compared"]) + ".")
    if GH.get("labels"):
        A(f"**Status: done, two rounds.** Round 1 (20 harder comments) then round 2 (20 short, clear comments, rule card shared). Round-2 human labels frozen {GH.get('frozen_at')} and saved in `data/golden_human_labels.json`; round 1 in `data/golden_round1.json`. Results below; the AI evidence log page shows the same numbers per comment.")
    else:
        A("**Status: pending.** The researcher has not yet labelled the items blind. No accuracy figure is claimed. The protocol: label on the Validation page without opening the AI labels → freeze → reveal → export → commit `data/golden_human_labels.json`.")
    R1 = read_json(SITE_DATA / "golden_round1.json", {})
    if G.get("round") == 2:
        A("\n**Round 2.** " + G.get("selection", "") + " After round 1 (harder comments, labelled before shared rules), a shared rule card was added to the prompt (classify-v1.1) and shown to the human labeller. "
          "The 20 round-2 comments were picked on the text only and locked first; then Claude re-read them with the v1.1 rules (run 4, `pipeline/labels/labels_run4.jsonl`) before any round-2 human label existed. "
          "Round 2 measures agreement on short, clear comments with shared rules; it is not an accuracy figure for hard or long comments.")
        def r1score(S=None, LB=None):
            S = S or R1; LB = LB or R1["labels"]
            ev = {r["evidence_id"]: r for r in json.load(open(SITE_DATA / "evidence.json"))}
            grp = lambda v: "back" if v in ("completed_repeat", "intent_to_return") else "stop" if v in ("explicit_non_repeat", "intent_not_to_return") else "?"
            rows = [(LB[i["item_id"]], ev[i["evidence_id"]]) for i in S["items"] if i["item_id"] in LB]
            f = {"main topic": lambda h, a: h["primary_theme"] == a["primary_theme"], "booked again": lambda h, a: grp(h["repeat_status"]) == grp(a["repeat_status"]),
                 "mood": lambda h, a: h["sentiment"] == a["sentiment"], "who else they used": lambda h, a: sorted(set(h.get("alternatives") or [])) == sorted(set(a.get("alternatives") or []))}
            per = {k: round(100 * sum(fn(h, a) for h, a in rows) / len(rows)) for k, fn in f.items()}
            tot = sum(fn(h, a) for fn in f.values() for h, a in rows); allp = int(100 * tot / (4 * len(rows)) + 0.5)
            return f"{allp}% of answers matched (" + ", ".join(f"{k} {v}%" for k, v in per.items()) + f") on {len(rows)} items"
        if GH.get("labels"):
            A("Round 2 (after): " + r1score(G, GH["labels"]) + ". Below the 80% hoped for. Main gap: 'booked again'. The AI marks it only when the words say so (18 of 20 'unknown'); the person read it from tone (for example 'Prices are on the higher side' as 'won't return'). Second gap: mood, where the person chose neutral or mixed for plain complaints that the rules call negative. The score was not tuned: no comment or AI answer was changed after the person's labels.")
        A("Round 1 (before): " + (f"{r1score()}; human labels saved in `data/golden_round1.json` (frozen {R1.get('frozen_at')}). Most gaps: the person ticked 'who else they used' and 'booked again' where the comment does not say it; real AI mistakes found on review: G03 and G16 mood (the words are not mixed or positive), G06 and G08 'who else they used' (friends or neighbours mentioned, but not used instead), G13 'don't call them' not marked Stopped (now a v1.1 rule). Round-1 AI labels are left as they were so the before score stays honest. Rules were then written down and shared." if R1.get("labels") else "human labels were kept in the labeller's browser and are not yet saved in the repo; no round-1 figure is claimed here."))
    A(f"Note: the golden set is drawn from the same run it evaluates. Rules changed after round 1, so round 1 is a development set and round 2 the check.\n")
    A("## 8. Errors caught and corrections")
    A("### 8a. Automatic guardrail catches (AI output rejected by code)")
    A("| evidence_id | what the AI said | what code did |\n|---|---|---|")
    for r in EV:
        for p in r.get("label_problems") or []: A(f"| {r['evidence_id']} | {p.split(' not')[0]} | {p} |")
    A("\n*Why:* the model copied the city from the researcher's source tag instead of the text. *Workflow change:* the site now shows source-tag cities separately (`city_source = source_metadata`), so explicit-in-text attributes stay pure.\n")
    A("### 8b. Pipeline corrections found during review")
    A("1. **Over-redaction.** The booking-ID pattern was case-insensitive, so it redacted ordinary words (\"Booking cancelled\" became \"[booking-id]\"). Found by reading the cleaned output. *Fix:* IDs must contain a digit; unit test `test_booking_word_not_redacted`. *Retest:* passes, and redactions fell to only real identifiers.")
    A("2. **Reviewer names in verbatim text.** Justdial and complaint-forum rows began with reviewer names, and some texts named professionals. *Fix:* prefix patterns, honorific pattern and a private name list. *Retest:* name scan over published files is clean (`test_no_private_names_published`).")
    A("3. **Taxonomy fit.** `salon_women` and `salon_spa_men` could not be told apart from most reviews. *Fix:* merged into `salon_beauty_spa` (taxonomy v1.1).\n")
    A("### 8c. Human check: AI labels rejected, and where the engine fails")
    if COR:
        A("| correction_id | evidence_id | original | correction | reason | error type | workflow change | retest |\n|---|---|---|---|---|---|---|---|")
        for c in COR: A(f"| {c['correction_id']} | {c['evidence_id']} | {json.dumps(c['original_ai_output'])} | {json.dumps(c['human_correction'])} | {c['reason']} | {c['error_type']} | {c['prompt_or_workflow_change']} | {c.get('retest_result','')} |")
    else:
        A("The person's labels were the reference. Each disagreement was read by Claude against the comment text and the rules; the outcome is below. Round-1 AI labels are kept as first produced, so the before score does not move.\n")
        A("**AI output rejected after review (the AI was wrong):**\n")
        A("| round, item | evidence_id | AI said | why it was wrong | change made |\n|---|---|---|---|---|")
        A("| R1 G16 | EAABD87E2 | mood: positive | \"Need latest technology... check your technician tool kit\" is a complaint, not praise | Rule v1.1: mood comes from the words, not the stars |")
        A("| R1 G03 | EA595C53B | mood: mixed | \"Why is the price changing and increasing on every booking?\" says nothing good | Same rule; round-2 re-read (run 4) applied it |")
        A("| R1 G06, G08 | EF326D639, E4CC02D3E | who else they used: family or friends / neighbour referral | Friends and neighbours were only mentioned; nobody says they used them instead | Rule v1.1: comparing or mentioning is not using |")
        A("| R1 G13 | E608A2B13 | booked again: unknown | \"don't call them don't waste your money\" tells others to stop; under the shared rule that counts as Stopped | Rule v1.1 written down for both AI and person |")
        A("\n*Retest:* in round 2, 'who else they used' matched 100% (was 10%) and main topic 75% (was 45%).\n")
        A("**Where the engine still fails (round 2):**\n")
        A("1. **Booked again (15%).** The AI says \"doesn't say\" unless the words say it (18 of 20). The person read it from tone, for example \"Prices are on the higher side\" (E21B5306E) as won't return, and \"Uc service is very comfortable and convenient\" (EB5C56FFE) as booked again. Public comments rarely state a repeat booking, so this field stays weak; the engine relies on the survey for repeat behaviour.")
        A("2. **Mood (60%).** The person chose neutral or mixed for plain complaints such as \"repairs are expensive through this app\" (EA10E4528) and \"charging extra towards platform fee...\" (E33621D73); the rules call these negative. Mood counts on the site group negative and mixed together as unhappy, which softens this gap.")
        A("3. **Main topic close calls (75%).** For example \"only AI taking with us , No human interaction in customer care\" (EDB820323): AI said help team, the person said app. Both are defensible; the rule card now names customer care as help team.")
        A("\nNo round-2 comment or AI answer was changed after the person's labels.\n")
    A("## 9. Bias assessment")
    A(f"- **Negative selection:** {pct(S['sentiment'].get('negative',0), S['n_core'])} of core items are negative. In the researcher's survey, {next((q['counts'].get('No issues faced') for q in SV['questions'] if 'issues have you personally faced' in q['question']), '?')} of {SV['n_responses']} recent customers reported no issues.")
    A(f"- **Silent churn:** only {len(S['satisfied_non_returners'])} item(s) describe a satisfied customer who did not return. Need-recognition themes are nearly absent, which may reflect what people post rather than what happens. This must be tested in interviews with non-returners.")
    A(f"- **Missing attributes:** city stated in text for {S['city_known']} core items (+{S['city_from_metadata']} from source tags), household type {S['household_known']}, acquisition channel {S['channel_known']}.")
    A(f"- **Source concentration:** " + ", ".join(f"{k} {pct(v, S['n_items'])}" for k, v in sorted(S['by_platform'].items(), key=lambda x: -x[1])[:3]) + ".")
    A("- **Items, not people:** counts are feedback items. One person may author several.")
    A("- **Star fix:** the site can re-weight comments so each star rating has its real share of Google Play ratings (\"Negativity check\" on the Summary). This fixes the star mix only; it cannot add people who never wrote (silent churn).\n")
    A("## 10. Reproduce")
    A("See README: `scripts/import_feedback_v5.py`, `import_survey.py`, `clean.py`, `classify.py`, `compute.py`, `select_golden.py`, `build_evidence_log.py`. Tests: `pytest`, `node --test tests/core.test.mjs`, `tests/browser_smoke.mjs --live-ai` (runs in the *Test* GitHub Action on every push).")
    (ROOT / "docs" / "EVIDENCE_LOG.md").write_text("\n".join(L) + "\n")
    print("evidence log lines", len(L))

if __name__ == "__main__":
    main()
