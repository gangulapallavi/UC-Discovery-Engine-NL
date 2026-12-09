# UC Discovery Engine: understanding the next booking

An AI-powered research engine that turns public Urban Company customer feedback into evidence-backed, comparable
opportunities for one metric: **the share of customers who complete another booking within 90 days of a core-category
anchor booking.** Part 1 of a NextLeap Product Management case. Independent student work, not affiliated with Urban Company.

**Live site:** https://gangulapallavi.github.io/UC-Discovery-Engine-NL/ (after GitHub Pages is enabled; see `docs/DEPLOY.md`)

## What it does
| Module | What you can do |
|---|---|
| Overview | Metric, actual coverage, observations, bias warning, top opportunities |
| Evidence | Search and filter every item; see source, AI labels, verified quote |
| Journey | Evidence per journey stage, marked gaps, survey view of the "next need" moment |
| Who's different | Returners vs non-returners vs unknown, categories, satisfied non-returners, survey splits |
| Opportunities | Support / counter-evidence / sources, computed evidence strength, your ratings, weights, sensitivity |
| Ask the engine | Grounded Q&A: retrieval plus an in-browser LLM, with automatic citation, quote and number checks |
| AI lab | Paste or upload CSV/XLSX/JSON, analyse live with in-browser AI; nothing is uploaded |
| Validation | Blind golden-set labelling, freeze, reveal, agreement, F1, intervals, correction log |
| Evidence log | Sources, exclusions, models, prompts, run history, taxonomy, bias and limits |
| Export | CSV/JSON data, opportunity register, validation report, slide summary |

## AI: everything runs on GitHub Pages
No server, no API keys. Models download from the public Hugging Face hub and run in the visitor's browser:
- `Xenova/nli-deberta-v3-xsmall` (zero-shot classification, CPU) and `Xenova/all-MiniLM-L6-v2` (embeddings), via Transformers.js 4.3.2.
- `Qwen2.5-1.5B-Instruct` or `Llama-3.2-1B-Instruct` via WebLLM 0.2.89. This needs WebGPU (desktop Chrome or Edge). Ask the Desk always answers from computed evidence; the model only rewrites that answer when WebGPU is available.
- The batch labels in `data/evidence.json` were produced by Claude (claude-opus-5-5) in a logged session under `prompts/classify_v1.md`, then validated by `scripts/classify.py`. See `data/run_log.json`.

## Run locally
```bash
python3 -m http.server 8000      # then open http://localhost:8000
```
Rebuild the data (needs your private files in `private/`, which is git-ignored):
```bash
pip install -r requirements.txt
python scripts/import_feedback_v5.py && python scripts/import_survey.py   # researcher files
python scripts/collect_play.py; python scripts/collect_appstore.py; python scripts/collect_reddit.py   # or the "Collect public feedback" Action
python scripts/clean.py
python scripts/classify.py --backend import --file pipeline/labels/labels_run1.jsonl --model-version "claude-opus-5-5 (Claude Code session, batch run 1)"
python scripts/compute.py && python scripts/select_golden.py
```
Tests: `python -m pytest -q tests`, `node --test tests/core.test.mjs`, `node tests/browser_smoke.mjs http://localhost:8000/ --live-ai`.

## Repository map
`index.html`, `assets/` site · `data/` published, redacted data the site reads · `scripts/` collection, cleaning, classification, analysis ·
`prompts/` versioned prompts · `pipeline/` cleaned items, AI label runs, exclusions · `tests/` unit and browser tests · `docs/` evidence log, deploy and testing guides · `.github/workflows/` collection and test automation.

## Privacy and data rules
Public pages only, no logged-in Urban Company pages. Phone numbers, emails, booking IDs and person names are redacted. The researcher survey is published as aggregates only. Raw pulls and researcher files stay out of `main`.
