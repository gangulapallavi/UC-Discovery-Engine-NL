// Pure, deterministic helpers shared by the site and the Node tests (no DOM, no network).

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const normQuote = (s) => String(s || "").replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
export const quoteVerified = (quote, text) => !!quote && normQuote(text).includes(normQuote(quote));

// Spreadsheet formula injection: prefix cells that a spreadsheet would execute.
export function csvCell(v) {
  let s = Array.isArray(v) ? v.join("; ") : v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
export const toCSV = (rows, cols) => [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\r\n");

export function themesOf(r) {
  const t = r.primary_theme ? [r.primary_theme, ...(r.secondary_themes || [])] : [];
  if (r.emergent_theme) t.push("emergent:" + r.emergent_theme);
  return t;
}

// Same rules as scripts/classify.py validate(): coerce AI output to the taxonomy and flag problems.
export function validateLabel(label, text, tax) {
  const probs = [], out = {};
  const enums = { category: tax.categories, journey_stage: tax.journey_stage, sentiment: tax.sentiment, repeat_status: tax.repeat_status, evidence_type: tax.evidence_type };
  for (const [f, allowed] of Object.entries(enums)) {
    let v = label?.[f] ?? "unknown";
    if (!allowed.includes(v)) { probs.push(`${f}=${JSON.stringify(v)} not in taxonomy`); v = "unknown"; }
    out[f] = v;
  }
  for (const [f, allowed] of [["need_trigger", tax.need_trigger], ["alternatives", tax.alternatives]]) {
    let vals = label?.[f] || []; if (typeof vals === "string") vals = [vals];
    const bad = vals.filter((v) => !allowed.includes(v) && v !== "unknown");
    if (bad.length) probs.push(`${f} dropped ${bad.join(", ")}`);
    out[f] = vals.filter((v) => allowed.includes(v));
  }
  for (const f of ["expectations", "barriers", "unmet_needs"]) {
    let vals = label?.[f] || []; if (typeof vals === "string") vals = [vals];
    out[f] = vals.map((v) => String(v).slice(0, 120)).filter((v) => v.trim() && v.toLowerCase() !== "unknown");
  }
  const themeIds = tax.themes.map((t) => t.id);
  let pt = label?.primary_theme;
  if (!themeIds.includes(pt)) { probs.push(`primary_theme=${JSON.stringify(pt)} invalid`); pt = "other_emergent"; }
  out.primary_theme = pt;
  out.secondary_themes = (label?.secondary_themes || []).filter((t) => themeIds.includes(t) && t !== pt);
  out.contradicts_themes = (label?.contradicts_themes || []).filter((t) => themeIds.includes(t));
  for (const f of ["city", "household_type", "acquisition_channel"]) {
    let v = String(label?.[f] || "unknown").trim();
    if (v.toLowerCase() !== "unknown" && !text.toLowerCase().includes(v.toLowerCase())) { probs.push(`${f}=${JSON.stringify(v)} not stated in text, set to unknown`); v = "unknown"; }
    out[f] = v || "unknown";
  }
  const rw = label?.repeat_window_days; out.repeat_window_days = typeof rw === "number" && rw > 0 ? rw : null;
  out.emergent_theme = label?.emergent_theme || null;
  out.interpretation = String(label?.interpretation || "").slice(0, 300);
  out.confidence = ["high", "medium", "low"].includes(label?.confidence) ? label.confidence : "low";
  out.relevant = label?.relevant !== false;
  out.supporting_quote = String(label?.supporting_quote || "").slice(0, 240);
  out.quote_verified = quoteVerified(out.supporting_quote, text);
  if (out.supporting_quote && !out.quote_verified) probs.push("supporting_quote is not an exact excerpt of the text");
  if (!out.supporting_quote) probs.push("no supporting quote");
  out.needs_review = !!label?.needs_review || probs.length > 0 || out.confidence === "low";
  out.problems = probs;
  return out;
}

export function extractJSON(text) {
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  if (s < 0 || e <= s) throw new Error("no JSON object in model output");
  return JSON.parse(text.slice(s, e + 1));
}

// ---------- golden-set metrics ----------
export const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
export function agreement(pairs) { // pairs: [{human, ai}] for single-label fields
  const ev = pairs.filter((p) => p.human !== undefined && p.human !== null && p.human !== "");
  const match = ev.filter((p) => p.human === p.ai).length;
  return { matched: match, evaluated: ev.length, excluded: pairs.length - ev.length, pct: pct(match, ev.length) };
}
export function microF1(pairs) { // pairs: [{human:[...], ai:[...]}]; empty sets are valid labels ("none")
  let tp = 0, fp = 0, fn = 0, exact = 0;
  for (const { human, ai } of pairs) {
    const h = new Set(human || []), a = new Set(ai || []);
    for (const x of a) (h.has(x) ? tp++ : fp++);
    for (const x of h) if (!a.has(x)) fn++;
    if (h.size === a.size && [...h].every((x) => a.has(x))) exact++;
  }
  const denom = 2 * tp + fp + fn;
  return { tp, fp, fn, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null,
           f1: denom ? (2 * tp) / denom : null, exact_set_match: exact, n: pairs.length };
}
// Wilson 95% interval for a proportion, to show how uncertain ~20-item accuracy is.
export function wilson(k, n, z = 1.96) {
  if (!n) return null;
  const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}

// ---------- opportunity scoring (mirror of scripts/compute.py) ----------
export function weightedScore(ratings, weights) {
  const scored = Object.entries(weights).filter(([k]) => ratings[k] !== null && ratings[k] !== undefined);
  if (!scored.length) return { score: null, complete: false, scored: [] };
  const score = scored.reduce((s, [k, w]) => s + (w * ratings[k]) / 5, 0) * 100;
  return { score: Math.round(score * 10) / 10, complete: scored.length === Object.keys(weights).length, scored: scored.map(([k]) => k) };
}

// ---------- lexical retrieval (always available; embeddings improve it when loaded) ----------
const STOP = new Set("a an the and or of to in on for with is are was were be been it this that they them their i we you my our me do does did not no so as at by from but if than then there what why how who when which will would can could should about into after before again more most very just also only have has had customers customer urban company uc service services".split(" "));
export const tokens = (s) => String(s).toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) || [];
export function bm25Index(docs) {
  const N = docs.length, df = new Map(), lens = [], tfs = [];
  for (const d of docs) { const t = tokens(d); lens.push(t.length); const tf = new Map(); t.forEach((w) => tf.set(w, (tf.get(w) || 0) + 1)); tfs.push(tf); for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1); }
  const avg = lens.reduce((a, b) => a + b, 0) / Math.max(1, N);
  return (q) => { const qt = tokens(q); return tfs.map((tf, i) => qt.reduce((s, w) => { const f = tf.get(w) || 0; if (!f) return s; const idf = Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5)); return s + (idf * f * 2.2) / (f + 1.2 * (0.25 + 0.75 * lens[i] / avg)); }, 0)); };
}
export const cosine = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
