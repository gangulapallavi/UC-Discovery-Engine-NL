# Helper used to write the run-1 labels produced by Claude (claude-opus-5-5) in a Claude Code session,
# following prompts/classify_v1.md. Each call is one item's JSON output; nothing here is a human label.
import json
OUT = []
def L(eid, cat, stage, sent, rep, prim, quote, interp, sec=(), trig=(), alts=(), barriers=(), unmet=(), exp=(), contra=(),
      etype="explicit", conf="high", review=False, rel=True, emergent=None, rwd=None, city="unknown", hh="unknown", chan="unknown"):
    OUT.append(dict(evidence_id=eid, relevant=rel, category=cat, city=city, household_type=hh, acquisition_channel=chan,
        journey_stage=stage, sentiment=sent, repeat_status=rep, repeat_window_days=rwd, expectations=list(exp), need_trigger=list(trig),
        barriers=list(barriers), alternatives=list(alts), unmet_needs=list(unmet), primary_theme=prim, secondary_themes=list(sec),
        emergent_theme=emergent, contradicts_themes=list(contra), supporting_quote=quote, interpretation=interp,
        evidence_type=etype, confidence=conf, needs_review=review))
def dump(path):
    with open(path, "a") as f:
        for o in OUT: f.write(json.dumps(o, ensure_ascii=False) + "\n")
    print("wrote", len(OUT))
