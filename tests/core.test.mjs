// Run: node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { csvCell, toCSV, validateLabel, quoteVerified, agreement, microF1, wilson, weightedScore, bm25Index, esc } from "../assets/core.js";
import fs from "node:fs";
const tax = JSON.parse(fs.readFileSync(new URL("../data/taxonomy.json", import.meta.url)));

test("formula injection neutralised", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("+1"), "'+1"); assert.equal(csvCell("-2"), "'-2"); assert.equal(csvCell("@x"), "'@x");
  assert.ok(toCSV([{ a: "x,y" }], ["a"]).endsWith('"x,y"'));
});
test("html escaped", () => assert.equal(esc("<img src=x onerror=alert(1)>"), "&lt;img src=x onerror=alert(1)&gt;"));
test("quote verification", () => {
  assert.ok(quoteVerified("taps  started leaking", "The taps started leaking."));
  assert.ok(!quoteVerified("taps exploded", "The taps started leaking."));
});
test("validateLabel coerces and flags", () => {
  const l = validateLabel({ primary_theme: "nope", sentiment: "angry", city: "Pune", supporting_quote: "zzz" }, "Bad clean in my flat", tax);
  assert.equal(l.primary_theme, "other_emergent"); assert.equal(l.sentiment, "unknown"); assert.equal(l.city, "unknown");
  assert.equal(l.quote_verified, false); assert.ok(l.needs_review); assert.ok(l.problems.length >= 4);
});
test("agreement and f1 arithmetic", () => {
  const a = agreement([{ human: "x", ai: "x" }, { human: "y", ai: "x" }, { human: "", ai: "x" }]);
  assert.deepEqual([a.matched, a.evaluated, a.excluded, a.pct], [1, 2, 1, 50]);
  const f = microF1([{ human: ["a", "b"], ai: ["a"] }, { human: [], ai: [] }]);
  assert.equal(f.tp, 1); assert.equal(f.fn, 1); assert.equal(f.fp, 0); assert.equal(f.exact_set_match, 1); assert.equal(f.f1, 2 / 3);
  assert.equal(microF1([{ human: [], ai: [] }]).f1, null);
  const [lo, hi] = wilson(17, 20); assert.ok(lo > 0.6 && hi < 0.96);
});
test("weighted score skips unscored dims", () => {
  const w = { evidence_strength: 0.3, retention_relevance: 0.25, customer_value: 0.2, customer_control: 0.15, feasibility: 0.1 };
  assert.deepEqual(weightedScore({ evidence_strength: 5 }, w).score, 30);
  assert.equal(weightedScore({}, w).score, null);
  assert.equal(weightedScore({ evidence_strength: 5, retention_relevance: 5, customer_value: 5, customer_control: 5, feasibility: 5 }, w).score, 100);
});
test("bm25 ranks the relevant doc first", () => {
  const f = bm25Index(["the AC leaked water after service", "cleaner was rude", "local technician fixed the fridge"]);
  const s = f("local technician"); assert.equal(s.indexOf(Math.max(...s)), 2);
});
