import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "scripts"))
from common import scrub_pii, shingles, jaccard, stable_id
from classify import validate, normalise_quote

def test_pii_redaction():
    t, n = scrub_pii("call me on 9876543210 or a@b.com, order id: UC12345678")
    assert "[phone]" in t and "[email]" in t and "[booking-id]" in t and n == 3

def test_booking_word_not_redacted():
    assert scrub_pii("Booking cancelled at the last moment")[1] == 0

def test_name_prefixes_removed():
    assert scrub_pii("Asha Rao (1.0): grouting got worse")[0] == "grouting got worse"
    assert scrub_pii("Ravi Kumar on Apr 5, 2026. My order was cancelled")[0] == "My order was cancelled"

def test_near_duplicate():
    a = shingles("the professional cancelled ten minutes before the slot and support only offered a reschedule")
    b = shingles("The professional cancelled ten minutes before the slot, and support only offered a reschedule!")
    assert jaccard(a, b) >= 0.8

def test_stable_ids():
    assert stable_id("reddit", "x") == stable_id("reddit", "x") != stable_id("reddit", "y")

def test_quote_must_be_substring():
    text = "The cleaner used acid and the taps started leaking."
    ok, _ = validate({"primary_theme": "trust_inconsistency", "supporting_quote": "taps started leaking"}, text)
    bad, probs = validate({"primary_theme": "trust_inconsistency", "supporting_quote": "taps were destroyed"}, text)
    assert ok["quote_verified"] and not bad["quote_verified"] and bad["needs_review"]

def test_unstated_city_rejected():
    lab, probs = validate({"primary_theme": "trust_inconsistency", "city": "Mumbai", "supporting_quote": "bad"}, "bad service")
    assert lab["city"] == "unknown" and any("city" in p for p in probs)

def test_invalid_enum_coerced():
    lab, probs = validate({"primary_theme": "made_up", "repeat_status": "maybe"}, "x")
    assert lab["primary_theme"] == "other_emergent" and lab["repeat_status"] == "unknown" and len(probs) >= 2

def test_published_data_consistent():
    root = pathlib.Path(__file__).resolve().parent.parent / "data"
    ev = json.load(open(root / "evidence.json")); st = json.load(open(root / "stats.json"))
    core = [r for r in ev if r["core"]]
    assert len(ev) == st["n_labelled"] and len(core) == st["n_core"]
    assert st["n_labelled"] + st["n_unlabelled"] == st["n_items"]
    assert all(r["ai_labelled"] for r in ev)  # only AI-read items are published
    assert sum(st["repeat_status"].values()) == len(core)
    for r in core:
        assert normalise_quote(r["supporting_quote"]) in normalise_quote(r["raw_text"]) or not r["quote_verified"]
    opp = json.load(open(root / "opportunities.json"))
    for o in opp["items"]:
        assert set(o["supporting_ids"]) <= {r["evidence_id"] for r in core}

def test_no_private_names_published():
    root = pathlib.Path(__file__).resolve().parent.parent / "data"
    blob = (root / "evidence.json").read_text() + (root / "survey.json").read_text()
    survey_name_q = "What is your name"
    assert survey_name_q not in blob

def test_interview_import_rules(tmp_path, monkeypatch):
    import import_interviews as ii
    f = tmp_path / "iv.csv"  # test fixture only; never published
    f.write_text("interview_id,consent,returned_90d,quote,researcher_note,themes\n"
                 "T1,yes,No,I just call the guy I know on 9876543210,,local_alternative\n"
                 "T2,no,yes,I booked again for AC service,,\n"
                 "T3,yes,yes,(paste quote),,\n"
                 "T4,yes,no,This is a simulated answer for practice,,\n")
    items, rej = ii.load(f)
    assert len(items) == 1 and "[phone]" in items[0]["quote"] and items[0]["returned_90d"] == "no"
    assert [r[1] for r in rej] == ["no recorded consent", "no customer quote", "marked as simulated"]

def test_run2_sample_is_stratified_and_fully_labelled():
    root = pathlib.Path(__file__).resolve().parent.parent
    smp = json.load(open(root / "pipeline/processed/run2_sample.json"))
    assert sum(x["sampled"] for x in smp["strata"]) == smp["n"] == len(smp["evidence_ids"])
    ev = {r["evidence_id"] for r in json.load(open(root / "data/evidence.json"))}
    removed = set(smp.get("removed_after_sampling", {}))
    assert set(smp["evidence_ids"]) - removed <= ev and not (removed & ev)
