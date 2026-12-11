# AI Evidence Log: UC Discovery Engine (Part 1)

Generated from the repository data by `scripts/build_evidence_log.py`. Dataset built 2026-12-11T19:56:47+00:00. Live engine: https://gangulapallavi.github.io/UC-Discovery-Engine-NL/

## 1. Objective, metric and scope
**Metric.** For a selected month, each customer whose first completed booking that month is in a core category (InstaHelp excluded) is an anchor, counted once. Numerator: anchors with at least one later qualifying completed booking (any category) within 90 days, excluding redos, warranty claims and refunded bookings. Denominator: anchors with a fully observed 90-day window. **Public feedback cannot measure this rate.** Stated intent is not completed behaviour, and review frequencies are never converted into a retention rate.

**Research questions.** Post-service expectations; how the next need is recognised; who customers turn to; stated reasons for (not) rebooking; off-app alternatives; returners vs non-returners; differences by category, city, household and channel where stated; recurring unmet needs.

**Constraints applied to opportunities.** No discounts, coupons, memberships, pricing changes, or changes to professional earnings or management. Customer-side only. Pricing themes are observed but rejected as opportunities.

## 2. Source register
| source_id | platform | access_method | collected_at | raw | eligible | duplicates | other exclusions | limitations |
|---|---|---|---|---|---|---|---|---|
| S02_APPSTORE | app_store | GitHub Action `collect.yml` → `scripts/collect_appstore.py` (public App Store RSS, India) | 2026-12-09 | 500 | 432 | 0 | 68 | RSS gives at most 500 recent reviews |
| S09_YOUTUBE_MANUAL | youtube | Copied by hand by the researcher from public YouTube comments (no login); handles and names removed; Hindi/Hinglish kept as written with an AI English translation in `translation_en` | 2026-12-09 | 12 | 12 | 0 | 0 | Two cleaning videos plus one review-video title; YouTube shows rounded ages ('1 year ago'), so dates are the latest possible date and flagged; price and scope questions under 6 words were dropped by the cleaner |
| S01_PLAY | google_play | GitHub Action `collect.yml` → `scripts/collect_play.py` (public Play reviews, India, newest first) | 2026-12-09 | 4000 | 2162 | 5 | 1833 | Newest reviews only (about 2 months); 1-star and 5-star heavy; most are very short |
| S10_RESEARCHER_V5 | app_store, complaint_forum, google_play, justdial, mouthshut, reddit, social, trustpilot, uc_company_hosted | Researcher-compiled sheet of public posts (manual collection) | 2026-12-09 | 234 | 172 | 0 | 62 | 135 items are researcher paraphrases, not verbatim |
| S20_SURVEY | Google Form (researcher) | own survey | n/a | 30 | aggregate only | n/a | names and timestamps removed | small convenience sample, self-reported |
| BUSINESS_CONTEXT | investor, news, aggregate pages | researcher sheet | n/a | 28 | kept separate | n/a | not customer feedback | context only |

Window start: 2025-06-17 (18 months). Exclusion reasons: {"too_short_low_information": 1905, "exact_duplicate": 4, "near_duplicate_of": 1, "removed_harmful_content": 1, "outside_window": 57}. Undated items kept and flagged: 24.
Items by platform: google_play 2163, app_store 436, trustpilot 108, uc_company_hosted 18, reddit 16, youtube 12, complaint_forum 12, mouthshut 7, justdial 4, social 2.
Core analysis set: **647** items (AI-labelled, relevant, India market, category not InstaHelp or Native products). Excluded from core: {"not_relevant_or_unlabelled": 1964, "non_core_category:instahelp": 109, "non_core_category:native_products": 46, "international": 12}.

Items read by AI, by platform: google_play 533, app_store 111, trustpilot 108, uc_company_hosted 18, reddit 16, youtube 12, complaint_forum 12, mouthshut 7, justdial 4, social 2 (823 of 2778; 1955 kept and counted but not read).

**Collection status of automated sources.** The *Collect public feedback* GitHub Action (`collect.yml`) was run by the researcher on 2026-12-09. Google Play returned 4,000 reviews and the App Store RSS 500. Reddit public JSON and GDELT news returned 0 items from the runner, and the YouTube collector was skipped because no `YT_API_KEY` secret is set; 12 YouTube comments were instead copied by hand (S09). Instagram, X, LinkedIn and Google Maps are not collected by code (no legitimate public API for this use); they can be added by hand through `templates/manual_comments_template.csv`.

**Sampling for AI labelling (run 2).** The new store reviews were too many to label in one logged session, so `scripts/sample_for_labelling.py` drew a seeded (20261210), stratified random sample of 640, proportional to each platform × star group, from the 2,596 new store reviews (`pipeline/processed/run2_sample.json`). One sampled review was removed by a person before analysis for hateful content (`pipeline/processed/removed_items.json`), leaving 639. The sample has the same star mix as everything collected; the star-fix reweighting to the Google Play rating histogram is applied on top.

## 3. Data dictionary and processing
Schema fields: `evidence_id`, `source_id`, `platform`, `source_url`, `raw_text`, `text_kind`, `published_at`, `collected_at`, `rating`, `category`, `city`, `city_display`, `city_source`, `household_type`, `acquisition_channel`, `journey_stage`, `sentiment`, `repeat_status`, `repeat_window_days`, `expectations`, `need_trigger`, `barriers`, `alternatives`, `unmet_needs`, `primary_theme`, `secondary_themes`, `emergent_theme`, `contradicts_themes`, `supporting_quote`, `quote_verified`, `interpretation`, `evidence_type`, `confidence`, `needs_review`, `model_version`, `prompt_version`, `validation_status`, `correction_notes`. Unknowns are `unknown` or empty lists, never guesses.

Pipeline: collect or import → 18-month window → minimum 6 words → exact and near-duplicate removal (5-word shingles, Jaccard ≥ 0.8) → PII redaction (phones, emails, booking IDs, name prefixes, honorific names, a private list of names found in review) → AI structured extraction → schema and taxonomy validation → explicit-only attribute check → exact-quote verification → deterministic counts and opportunity scoring.

## 4. Models, prompts and runs
| run | backend | model | prompt | attempted | ok | failed | schema problems | unverified quotes |
|---|---|---|---|---|---|---|---|---|
| R20261209191211 | import | claude-opus-5-5 (Claude Code session, batch run 1) | classify-v1.0 | 172 | 172 | 0 | 5 | 0 |
| R20261209191359 | import | claude-opus-5-5 (Claude Code session, batch run 1) | classify-v1.0 | 172 | 172 | 0 | 5 | 0 |
| R20261209192458 | import | claude-opus-5-5 (Claude Code session, batch run 1) | classify-v1.0 | 172 | 172 | 0 | 5 | 0 |
| R20261209210416 | import | claude-opus-5-5 (Claude Code session, batch run 2: stratified sample of store reviews) | classify-v1.0 | 639 | 639 | 0 | 0 | 0 |
| R20261209212112 | import | claude-opus-5-5 (Claude Code session, run 3: hand-copied YouTube comments) | classify-v1.0 | 12 | 12 | 0 | 0 | 0 |
| R20261210194444 | import | claude-opus-5-5 (Claude Code session, run 4: round-2 test set re-read with rule card v1.1) | classify-v1.1 | 20 | 20 | 0 | 0 | 0 |

Batch labels were produced by Claude (claude-opus-5-5) in a Claude Code session following `prompts/classify_v1.md`, written to `pipeline/labels/labels_run1.jsonl` (run 1, researcher set) and `pipeline/labels/labels_run2.jsonl` (run 2, store-review sample; batch files `run2_batch*.py`) and `pipeline/labels/labels_run3.jsonl` (run 3, hand-copied YouTube), `pipeline/labels/labels_run4.jsonl` (run 4, round-2 test set re-read with rule card v1.1), and imported through `scripts/classify.py`, which applies all the checks. Runs are idempotent: a re-run replaces labels by evidence_id, so nothing is double-counted. Live analysis on the site uses in-browser models: WebLLM (Qwen2.5-1.5B or Llama-3.2-1B, same prompt) or Transformers.js zero-shot (`Xenova/nli-deberta-v3-xsmall`) plus `Xenova/all-MiniLM-L6-v2` embeddings. Prompts: `prompts/classify_v1.md`, `prompts/assistant_v1.md`, `prompts/synthesis_v1.md`.

## 5. Taxonomy v1.1 and theme discovery
| theme | starting hypothesis | items (core, any position) |
|---|---|---|
| Unrecognised next need | yes | 0 |
| Unsure when to service again | yes | 1 |
| No post-service continuity | yes | 4 |
| Wants the same professional | no | 6 |
| Prefers local / off-app provider | yes | 17 |
| Only books when something breaks | yes | 0 |
| Hard to choose the right service | yes | 22 |
| No view of home maintenance | yes | 1 |
| Trust / inconsistent quality | yes | 134 |
| Convenience and reliability praised | yes | 200 |
| Price / extra charges perception | no | 145 |
| Support and complaint resolution | no | 162 |
| Slots, delays and cancellations | no | 121 |
| App and booking flow issues | no | 35 |
| Safety, privacy and conduct | no | 8 |
| Other / emergent | no | 3 |

Emergent themes proposed by the AI (not in the starting taxonomy): property_damage (16), service_option_removed (7), diagnosis_distrust (2), worker_fairness_concern (1), loyalty_not_valued (1), cannot_verify_work (1), pro_initiated_off_app (1), rating_credibility (1), post_service_safety (1). *Property damage* recurred often enough to become opportunity O13. *Diagnosis distrust* became O14.
Change log: v1.1 (2026-12-09): merged salon_women and salon_spa_men into salon_beauty_spa, because most reviews do not say whose service it was; added contradicts_themes for counter-evidence.

## 6. Opportunity comparison method
Weights (proposed, not official): evidence_strength 30%, retention_relevance 25%, customer_value 20%, customer_control 15%, feasibility 10%. Evidence strength is computed by code from support count, source diversity, share explicit and counter-evidence ratio (anchors below). The other four dimensions are human ratings, left **unscored** until rated. The site shows rank sensitivity at equal weights. Scores are prioritisation hypotheses, not measured uplift.

- **evidence_strength**: Computed from data: 1 = <5 supporting items or 1 source; 3 = 15+ items, 2+ sources, mixed explicitness; 5 = 40+ items, 3+ sources, mostly explicit, counter-evidence < 25% of support.
- **retention_relevance**: Analyst rating. 1 = no plausible path to a second completed booking in 90 days; 3 = indirect path; 5 = directly blocks or triggers the next booking.
- **customer_value**: Analyst rating. 1 = minor annoyance; 3 = real but occasional need; 5 = recurring, costly or stressful unmet need.
- **customer_control**: Analyst rating. 1 = needs pricing / pro pay / pro management changes (rejected); 3 = partly customer-side; 5 = fully addressable in the customer experience.
- **feasibility**: Analyst rating. 1 = major new capability; 3 = moderate build; 5 = can be prototyped and tested in days.

| id | hypothesis | support n/N | counter | sources | evidence strength |
|---|---|---|---|---|---|
| O1 | Customers do not notice their next home-service need until something fails, so the next booking never starts. | 0/647 | 0 | 0 | None |
| O2 | Customers do not know when a service should be repeated, so the right moment passes. | 1/647 | 2 | 1 | 1 |
| O3 | Nothing links one completed booking to the next (history, care advice, follow-up), so the relationship ends at completion. | 4/647 | 0 | 3 | 1 |
| O4 | Customers who liked a professional want them again and leave (or take them off-app) when they cannot. | 6/647 | 1 | 3 | 2 |
| O5 | For the next need, customers default to local providers, neighbours or WhatsApp contacts. | 17/647 | 6 | 3 | 3 |
| O6 | UC is used only for breakdowns, so bookings are rare and unpredictable. | 0/647 | 3 | 0 | None |
| O7 | Customers struggle to pick the right service or package and stall or mis-book. | 22/647 | 0 | 6 | 3 |
| O8 | Households lack a view of what needs care and when. | 1/647 | 0 | 1 | 1 |
| O9 | Variable quality between visits makes customers unsure the next booking will be as good. | 134/647 | 20 | 10 | 5 |
| O10 | Poor complaint resolution after a bad visit ends the relationship. | 162/647 | 5 | 8 | 5 |
| O11 | No slots, delays and cancellations push customers to alternatives at the moment of need. | 121/647 | 0 | 6 | 5 |
| O13 | Fear of damage to fittings, floors or appliances during a service makes customers hesitant to let UC into the home again. | 16/647 | 0 | 3 | 3 |
| O14 | Customers doubt repair diagnoses and quotes, check with brand or local technicians, and take the next repair elsewhere. | 2/647 | 0 | 2 | 1 |
| O12 | Perceived high prices or add-on charges deter rebooking. **(rejected: constraint)** | 145/647 | 9 | 7 | 5 |

## 7. Validation: golden set
20 items selected deterministically (seed 20261211). Criteria: short and clear, 1 star (4), short and clear, 5 star (4), short and clear, 3 star (4), short and clear, 2 star (4), short and clear, 4 star (4). Fields compared: repeat_status, primary_theme, secondary_themes, sentiment, alternatives.
**Status: done, two rounds.** Round 1 (20 harder comments) then round 2 (20 short, clear comments, rule card shared). Round-2 human labels frozen 2026-12-10 (locked in the browser, exported as golden_set_comparison.csv) and saved in `data/golden_human_labels.json`; round 1 in `data/golden_round1.json`. Results below; the AI evidence log page shows the same numbers per comment.

**Round 2.** Round 2 test set: 20 short, clear comments, picked on the TEXT ONLY (never on the AI's answers or on whether it was right).
Rules: main services only (no InstaHelp / Native), the customer's own English words, 6-25 words, at most 2 sentences,
not a headline, not in round 1, has a star rating. Then 4 comments per star (1 to 5) so happy and unhappy are mixed.
Seeded so anyone can re-run it and get the same 20. Round 1 is kept in golden_round1.json as the 'before' score. After round 1 (harder comments, labelled before shared rules), a shared rule card was added to the prompt (classify-v1.1) and shown to the human labeller. The 20 round-2 comments were picked on the text only and locked first; then Claude re-read them with the v1.1 rules (run 4, `pipeline/labels/labels_run4.jsonl`) before any round-2 human label existed. Round 2 measures agreement on short, clear comments with shared rules; it is not an accuracy figure for hard or long comments.
Round 2 (after): 63% of answers matched (main topic 75%, booked again 15%, mood 60%, who else they used 100%) on 20 items. Below the 80% hoped for. Main gap: 'booked again'. The AI marks it only when the words say so (18 of 20 'unknown'); the person read it from tone (for example 'Prices are on the higher side' as 'won't return'). Second gap: mood, where the person chose neutral or mixed for plain complaints that the rules call negative. The score was not tuned: no comment or AI answer was changed after the person's labels.
Round 1 (before): 36% of answers matched (main topic 45%, booked again 30%, mood 60%, who else they used 10%) on 20 items; human labels saved in `data/golden_round1.json` (frozen 2026-12-10T19:40:35.645Z). Most gaps: the person ticked 'who else they used' and 'booked again' where the comment does not say it; real AI mistakes found on review: G03 and G16 mood (the words are not mixed or positive), G06 and G08 'who else they used' (friends or neighbours mentioned, but not used instead), G13 'don't call them' not marked Stopped (now a v1.1 rule). Round-1 AI labels are left as they were so the before score stays honest. Rules were then written down and shared.
Note: the golden set is drawn from the same run it evaluates. Rules changed after round 1, so round 1 is a development set and round 2 the check.

## 8. Errors caught and corrections
### 8a. Automatic guardrail catches (AI output rejected by code)
| evidence_id | what the AI said | what code did |
|---|---|---|
| EBC8178AE | city='Mumbai' | city='Mumbai' not stated in text -> unknown |
| E87511C74 | city='Delhi' | city='Delhi' not stated in text -> unknown |
| ED841C15E | city='Delhi' | city='Delhi' not stated in text -> unknown |
| E5980B38E | city='Raipur' | city='Raipur' not stated in text -> unknown |
| E228613DA | city='Gurgaon' | city='Gurgaon' not stated in text -> unknown |

*Why:* the model copied the city from the researcher's source tag instead of the text. *Workflow change:* the site now shows source-tag cities separately (`city_source = source_metadata`), so explicit-in-text attributes stay pure.

### 8b. Pipeline corrections found during review
1. **Over-redaction.** The booking-ID pattern was case-insensitive, so it redacted ordinary words ("Booking cancelled" became "[booking-id]"). Found by reading the cleaned output. *Fix:* IDs must contain a digit; unit test `test_booking_word_not_redacted`. *Retest:* passes, and redactions fell to only real identifiers.
2. **Reviewer names in verbatim text.** Justdial and complaint-forum rows began with reviewer names, and some texts named professionals. *Fix:* prefix patterns, honorific pattern and a private name list. *Retest:* name scan over published files is clean (`test_no_private_names_published`).
3. **Taxonomy fit.** `salon_women` and `salon_spa_men` could not be told apart from most reviews. *Fix:* merged into `salon_beauty_spa` (taxonomy v1.1).

### 8c. Human check: AI labels rejected, and where the engine fails
The person's labels were the reference. Each disagreement was read by Claude against the comment text and the rules; the outcome is below. Round-1 AI labels are kept as first produced, so the before score does not move.

**AI output rejected after review (the AI was wrong):**

| round, item | evidence_id | AI said | why it was wrong | change made |
|---|---|---|---|---|
| R1 G16 | EAABD87E2 | mood: positive | "Need latest technology... check your technician tool kit" is a complaint, not praise | Rule v1.1: mood comes from the words, not the stars |
| R1 G03 | EA595C53B | mood: mixed | "Why is the price changing and increasing on every booking?" says nothing good | Same rule; round-2 re-read (run 4) applied it |
| R1 G06, G08 | EF326D639, E4CC02D3E | who else they used: family or friends / neighbour referral | Friends and neighbours were only mentioned; nobody says they used them instead | Rule v1.1: comparing or mentioning is not using |
| R1 G13 | E608A2B13 | booked again: unknown | "don't call them don't waste your money" tells others to stop; under the shared rule that counts as Stopped | Rule v1.1 written down for both AI and person |

*Retest:* in round 2, 'who else they used' matched 100% (was 10%) and main topic 75% (was 45%).

**Where the engine still fails (round 2):**

1. **Booked again (15%).** The AI says "doesn't say" unless the words say it (18 of 20). The person read it from tone, for example "Prices are on the higher side" (E21B5306E) as won't return, and "Uc service is very comfortable and convenient" (EB5C56FFE) as booked again. Public comments rarely state a repeat booking, so this field stays weak; the engine relies on the survey for repeat behaviour.
2. **Mood (60%).** The person chose neutral or mixed for plain complaints such as "repairs are expensive through this app" (EA10E4528) and "charging extra towards platform fee..." (E33621D73); the rules call these negative. Mood counts on the site group negative and mixed together as unhappy, which softens this gap.
3. **Main topic close calls (75%).** For example "only AI taking with us , No human interaction in customer care" (EDB820323): AI said help team, the person said app. Both are defensible; the rule card now names customer care as help team.

No round-2 comment or AI answer was changed after the person's labels.

## 9. Bias assessment
- **Negative selection:** 57.2% of core items are negative. In the researcher's survey, 15 of 30 recent customers reported no issues.
- **Silent churn:** only 1 item(s) describe a satisfied customer who did not return. Need-recognition themes are nearly absent, which may reflect what people post rather than what happens. This must be tested in interviews with non-returners.
- **Missing attributes:** city stated in text for 11 core items (+44 from source tags), household type 2, acquisition channel 1.
- **Source concentration:** google_play 77.9%, app_store 15.7%, trustpilot 3.9%.
- **Items, not people:** counts are feedback items. One person may author several.
- **Star fix:** the site can re-weight comments so each star rating has its real share of Google Play ratings ("Negativity check" on the Summary). This fixes the star mix only; it cannot add people who never wrote (silent churn).

## 10. Reproduce
See README: `scripts/import_feedback_v5.py`, `import_survey.py`, `clean.py`, `classify.py`, `compute.py`, `select_golden.py`, `build_evidence_log.py`. Tests: `pytest`, `node --test tests/core.test.mjs`, `tests/browser_smoke.mjs --live-ai` (runs in the *Test* GitHub Action on every push).
