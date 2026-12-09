"""AI structured extraction for every cleaned item.
Backends:
  --backend worker --url https://uc-discovery-ai.<you>.workers.dev   (Cloudflare Workers AI; reproducible by anyone with the Worker)
  --backend import --file data/processed/labels_<run>.jsonl          (labels produced in a logged Claude session)
Every output is schema-validated against the taxonomy, its supporting quote is verified as an exact substring,
and the run is appended to data/processed/run_log.json. Re-running replaces labels by evidence_id (no double counting)."""
import argparse, json, time, urllib.request
from common import PROC, SITE_DATA, LIST_FIELDS, read_json, write_json, now_iso

TAX = json.load(open(SITE_DATA / "taxonomy.json"))
THEMES = {t["id"] for t in TAX["themes"]}
ENUMS = {"category": TAX["categories"], "journey_stage": TAX["journey_stage"], "sentiment": TAX["sentiment"],
         "repeat_status": TAX["repeat_status"], "evidence_type": TAX["evidence_type"]}
MULTI_ENUMS = {"need_trigger": TAX["need_trigger"], "alternatives": TAX["alternatives"]}

def normalise_quote(s):
    return " ".join((s or "").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').split()).lower()

def validate(label: dict, text: str):
    """Coerce to schema; return (clean_label, problems). Unknown enum values become 'unknown' and are flagged."""
    probs, out = [], {}
    for f, allowed in ENUMS.items():
        v = label.get(f, "unknown")
        if v not in allowed: probs.append(f"{f}={v!r} not in taxonomy"); v = "unknown"
        out[f] = v
    for f, allowed in MULTI_ENUMS.items():
        vals = label.get(f) or []
        vals = [vals] if isinstance(vals, str) else vals
        bad = [v for v in vals if v not in allowed and v != "unknown"]
        if bad: probs.append(f"{f} dropped {bad}")
        out[f] = [v for v in vals if v in allowed]
    for f in ("expectations", "barriers", "unmet_needs"):
        vals = label.get(f) or []
        out[f] = [str(v)[:120] for v in ([vals] if isinstance(vals, str) else vals) if str(v).strip() and str(v).lower() != "unknown"]
    pt = label.get("primary_theme")
    if pt not in THEMES: probs.append(f"primary_theme={pt!r} invalid"); pt = "other_emergent"
    out["primary_theme"] = pt
    out["secondary_themes"] = [t for t in (label.get("secondary_themes") or []) if t in THEMES and t != pt]
    for f in ("city", "household_type", "acquisition_channel"):
        v = str(label.get(f) or "unknown").strip()
        # Explicit-only rule: a stated attribute must appear in the text.
        if v.lower() != "unknown" and v.lower() not in text.lower(): probs.append(f"{f}={v!r} not stated in text -> unknown"); v = "unknown"
        out[f] = v if v else "unknown"
    rw = label.get("repeat_window_days")
    out["repeat_window_days"] = rw if isinstance(rw, (int, float)) and rw > 0 else None
    out["emergent_theme"] = label.get("emergent_theme") or None
    out["contradicts_themes"] = [t for t in (label.get("contradicts_themes") or []) if t in THEMES]
    out["interpretation"] = str(label.get("interpretation") or "")[:300]
    out["confidence"] = label.get("confidence") if label.get("confidence") in ("high", "medium", "low") else "low"
    out["relevant"] = bool(label.get("relevant", True))
    q = str(label.get("supporting_quote") or "")
    out["supporting_quote"] = q[:240]
    out["quote_verified"] = bool(q) and normalise_quote(q) in normalise_quote(text)
    if q and not out["quote_verified"]: probs.append("supporting_quote is not a substring of the source text")
    out["needs_review"] = bool(label.get("needs_review")) or bool(probs) or out["confidence"] == "low"
    return out, probs

def call_worker(url, item):
    body = json.dumps({"text": item["raw_text"], "platform": item["platform"], "published_at": item["published_at"],
                       "rating": item["rating"], "taxonomy": {k: TAX[k] for k in ("categories", "journey_stage", "sentiment", "repeat_status", "need_trigger", "alternatives")} | {"themes": [t["id"] for t in TAX["themes"]]}}).encode()
    req = urllib.request.Request(url.rstrip("/") + "/classify", data=body, headers={"content-type": "application/json", "origin": "http://localhost:8000"})
    return json.load(urllib.request.urlopen(req, timeout=90))

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--backend", choices=["worker", "import"], required=True)
    ap.add_argument("--url"); ap.add_argument("--file"); ap.add_argument("--model-version", default=None)
    ap.add_argument("--prompt-version", default="classify-v1.0"); ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    items = read_json(PROC / "clean.json", [])
    labels = read_json(PROC / "labels.json", {})
    run = {"run_id": "R" + time.strftime("%Y%m%d%H%M%S"), "started_at": now_iso(), "backend": a.backend, "prompt_version": a.prompt_version,
           "n_attempted": 0, "n_ok": 0, "n_failed": 0, "n_schema_problems": 0, "n_quote_unverified": 0, "failures": []}
    if a.backend == "import":
        src = {}
        for line in open(a.file):
            if line.strip():
                d = json.loads(line); src[d["evidence_id"]] = d
        model = a.model_version or "unspecified"
    by_id = {i["evidence_id"]: i for i in items}
    todo = items[: a.limit] if a.limit else items
    for it in todo:
        eid = it["evidence_id"]
        if a.backend == "import" and eid not in src: continue
        run["n_attempted"] += 1
        try:
            if a.backend == "worker":
                resp = call_worker(a.url, it); raw = resp["result"]; model = resp["model"]
            else:
                raw = src[eid]
            lab, probs = validate(raw, it["raw_text"])
            lab.update(model_version=model, prompt_version=a.prompt_version, run_id=run["run_id"], problems=probs,
                       validation_status=labels.get(eid, {}).get("validation_status", "unreviewed"))
            labels[eid] = lab
            run["n_ok"] += 1; run["n_schema_problems"] += bool(probs); run["n_quote_unverified"] += not lab["quote_verified"]
        except Exception as e:
            run["n_failed"] += 1; run["failures"].append({"evidence_id": eid, "error": str(e)[:200]})
    run["finished_at"] = now_iso(); run["model_version"] = model if run["n_ok"] else None
    write_json(PROC / "labels.json", labels)
    log = read_json(PROC / "run_log.json", []); log.append(run); write_json(PROC / "run_log.json", log)
    print({k: v for k, v in run.items() if k != "failures"})

if __name__ == "__main__":
    main()
