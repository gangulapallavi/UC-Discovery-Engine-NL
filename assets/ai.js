// In-browser AI. Nothing is sent to any server: models download once from the public Hugging Face hub / jsDelivr CDN
// and run on the visitor's device. Two tiers:
//   1. Transformers.js (WASM/CPU, works in every modern browser): sentence embeddings + zero-shot NLI classifier.
//   2. WebLLM (WebGPU, desktop Chrome/Edge): a small instruction-tuned LLM for JSON extraction and grounded answers.
import { validateLabel, extractJSON, quoteVerified } from "./core.js";

export const MODELS = {
  embed: "Xenova/all-MiniLM-L6-v2",
  nli: "Xenova/nli-deberta-v3-xsmall",
  llmOptions: [
    { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", label: "Qwen2.5 1.5B Instruct (about 1 GB download, better)" },
    { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC", label: "Llama 3.2 1B Instruct (about 0.7 GB download, faster)" },
  ],
};
const TJS = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/+esm";
const WEBLLM = "https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm";

const state = { embed: null, nli: null, llm: null, llmId: null, status: {}, listeners: new Set() };
export const aiState = state;
export const onStatus = (fn) => state.listeners.add(fn);
function setStatus(key, s) { state.status[key] = s; state.listeners.forEach((f) => f(state.status)); }

export const hasWebGPU = () => typeof navigator !== "undefined" && !!navigator.gpu;

let tjs;
async function loadTJS() { if (!tjs) tjs = await import(TJS); return tjs; }
function progressCb(key, label) {
  const files = {};
  return (p) => {
    if (p.status === "progress" && p.total) { files[p.file] = [p.loaded, p.total]; const [l, t] = Object.values(files).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]); setStatus(key, { state: "loading", label, pct: Math.round((100 * l) / t) }); }
  };
}
export async function loadEmbedder() {
  if (state.embed) return state.embed;
  setStatus("embed", { state: "loading", label: MODELS.embed, pct: 0 });
  try {
    const { pipeline } = await loadTJS();
    state.embed = await pipeline("feature-extraction", MODELS.embed, { dtype: "q8", progress_callback: progressCb("embed", MODELS.embed) });
    setStatus("embed", { state: "ready", label: MODELS.embed });
    return state.embed;
  } catch (e) { setStatus("embed", { state: "error", label: MODELS.embed, error: String(e.message || e) }); throw e; }
}
export async function embed(texts) {
  const f = await loadEmbedder();
  const out = await f(texts, { pooling: "mean", normalize: true });
  return out.tolist();
}
export async function loadNLI() {
  if (state.nli) return state.nli;
  setStatus("nli", { state: "loading", label: MODELS.nli, pct: 0 });
  try {
    const { pipeline } = await loadTJS();
    state.nli = await pipeline("zero-shot-classification", MODELS.nli, { dtype: "q8", progress_callback: progressCb("nli", MODELS.nli) });
    setStatus("nli", { state: "ready", label: MODELS.nli });
    return state.nli;
  } catch (e) { setStatus("nli", { state: "error", label: MODELS.nli, error: String(e.message || e) }); throw e; }
}
export async function loadLLM(modelId) {
  if (state.llm && state.llmId === modelId) return state.llm;
  if (!hasWebGPU()) { const e = new Error("This browser has no WebGPU, so the in-browser LLM cannot run. Use desktop Chrome or Edge, or use the evidence-only mode."); setStatus("llm", { state: "error", label: modelId, error: e.message }); throw e; }
  setStatus("llm", { state: "loading", label: modelId, pct: 0 });
  try {
    const webllm = await import(WEBLLM);
    state.llm = await webllm.CreateMLCEngine(modelId, { initProgressCallback: (r) => setStatus("llm", { state: "loading", label: modelId, pct: Math.round((r.progress || 0) * 100), text: r.text }) });
    state.llmId = modelId;
    setStatus("llm", { state: "ready", label: modelId });
    return state.llm;
  } catch (e) { setStatus("llm", { state: "error", label: modelId, error: String(e.message || e) }); throw e; }
}

// ---------- prompts: read from /prompts so the site, scripts and docs share one versioned text ----------
let prompts;
export async function getPrompts() {
  if (prompts) return prompts;
  const [c, a] = await Promise.all([fetch("prompts/classify_v1.md").then((r) => r.text()), fetch("prompts/assistant_v1.md").then((r) => r.text())]);
  const classifySystem = c.split("## System\n")[1].split("## User")[0].trim();
  const classifyFull = classifySystem.split("## Schema")[0].trim() + "\n\nSchema:\n" + c.split("## Schema\n")[1].split("## User")[0].trim();
  const assistSystem = a.split("System:\n")[1].split("\nUser:")[0].trim();
  prompts = { classify: classifyFull, assist: assistSystem, classifyVersion: (c.match(/prompt_version: ([\w.-]+)/) || [])[1], assistVersion: (a.match(/prompt_version: ([\w.-]+)/) || [])[1] };
  return prompts;
}

// ---------- classification of NEW feedback ----------
const SENT = { "positive experience": "positive", "negative experience": "negative", "mixed experience": "mixed", "neutral question or statement": "neutral" };
const REPEAT = {
  "the customer has used or booked the service more than once": "completed_repeat",
  "the customer stopped using it or switched to someone else": "explicit_non_repeat",
  "the customer says they will book again": "intent_to_return",
  "the customer says they will never use it again": "intent_not_to_return",
};
const ALT_RULES = [
  ["local_provider", /\blocal (guy|technician|person|shop|maid|vendor|worker)|independent technician|nearby shop\b/i],
  ["neighbour_or_society_referral", /\bneighbou?r|society|building (folks|people)|apartment group\b/i],
  ["whatsapp_or_society_group", /whatsapp|mygate|nobrokerhood/i],
  ["competitor_app", /snabbit|nobroker|housejoy|pronto|justdial|sulekha/i],
  ["brand_service_centre", /service cent(er|re)|brand technician|company technician|official (technician|representative)|(lg|samsung|voltas|daikin|bosch|whirlpool|kent|aquaguard) (technician|service)/i],
  ["same_pro_off_app", /personal number|outside the app|directly (call|book)|off[- ]app/i],
  ["diy", /did it myself|myself fixed|diy\b/i],
  ["family_or_friends", /\b(friend|relative|family) (fixed|did|recommended)/i],
];
const sentences = (t) => (t.match(/[^.!?\n]+[.!?]*/g) || [t]).map((s) => s.trim()).filter((s) => s.length > 3);

export async function classifyZeroShot(text, tax) {
  const nli = await loadNLI();
  const themeLabel = Object.fromEntries(tax.themes.filter((t) => t.id !== "other_emergent").map((t) => [t.desc.replace(/\.$/, ""), t.id]));
  const th = await nli(text, Object.keys(themeLabel), { multi_label: true, hypothesis_template: "In this review: {}." });
  const ranked = th.labels.map((l, i) => [themeLabel[l], th.scores[i]]);
  const primary = ranked[0][1] >= 0.35 ? ranked[0][0] : "other_emergent";
  const secondary = ranked.slice(1).filter(([, s]) => s >= 0.6).map(([id]) => id).slice(0, 3);
  const se = await nli(text, Object.keys(SENT), { hypothesis_template: "This is a {}." });
  const rp = await nli(text, Object.keys(REPEAT), { multi_label: true, hypothesis_template: "In this review, {}." });
  const repeat = rp.scores[0] >= 0.75 ? REPEAT[rp.labels[0]] : "unknown";
  // Supporting quote: the sentence most similar to the primary theme description – an exact excerpt by construction.
  let quote = sentences(text)[0] || text.slice(0, 200);
  try {
    const sents = sentences(text).slice(0, 25);
    const desc = tax.themes.find((t) => t.id === primary)?.desc || "";
    const [d, ...sv] = await embed([desc, ...sents]);
    let best = -1; sv.forEach((v, i) => { const s = v.reduce((a, x, j) => a + x * d[j], 0); if (s > best) { best = s; quote = sents[i]; } });
  } catch { /* embedding failed: keep first sentence */ }
  const raw = {
    relevant: true, category: "unknown", journey_stage: "unknown", sentiment: SENT[se.labels[0]], repeat_status: repeat,
    primary_theme: primary, secondary_themes: secondary, alternatives: ALT_RULES.filter(([, re]) => re.test(text)).map(([k]) => k),
    need_trigger: [], supporting_quote: quote.slice(0, 240), evidence_type: repeat === "unknown" ? "unknown" : "inferred",
    confidence: ranked[0][1] > 0.8 ? "medium" : "low", interpretation: "Zero-shot NLI scores; no generative reasoning.",
  };
  const label = validateLabel(raw, text, tax);
  label.scores = { themes: ranked.slice(0, 6), sentiment: se.labels.map((l, i) => [SENT[l], se.scores[i]]), repeat: rp.labels.map((l, i) => [REPEAT[l], rp.scores[i]]) };
  label.model_version = MODELS.nli + " (zero-shot NLI) + " + MODELS.embed + " + keyword rules for alternatives";
  label.prompt_version = "zeroshot-v1.0";
  return label;
}

export async function classifyLLM(text, tax, meta = {}) {
  const engine = state.llm; if (!engine) throw new Error("LLM not loaded");
  const p = await getPrompts();
  const taxo = { categories: tax.categories, journey_stage: tax.journey_stage, sentiment: tax.sentiment, repeat_status: tax.repeat_status, need_trigger: tax.need_trigger, alternatives: tax.alternatives, themes: tax.themes.map((t) => t.id) };
  const user = `TAXONOMY: ${JSON.stringify(taxo)}\nFEEDBACK (source=${meta.platform || "manual"}, date=${meta.published_at || "unknown"}, rating=${meta.rating ?? "unknown"}):\n<<<\n${text.slice(0, 2000)}\n>>>`;
  let lastErr, raw = "";
  for (let attempt = 1; attempt <= 2; attempt++) {
    const r = await engine.chat.completions.create({ messages: [{ role: "system", content: p.classify }, { role: "user", content: user }], temperature: 0, max_tokens: 700, response_format: { type: "json_object" } });
    raw = r.choices[0].message.content;
    try {
      const label = validateLabel(extractJSON(raw), text, tax);
      label.model_version = state.llmId + " (WebLLM, in-browser)"; label.prompt_version = p.classifyVersion; label.attempts = attempt;
      return label;
    } catch (e) { lastErr = e; }
  }
  const err = new Error("The model returned malformed JSON twice: " + lastErr.message); err.raw = raw; throw err;
}

// ---------- grounded research assistant ----------
export async function answerLLM(question, evidence, stats) {
  const engine = state.llm; if (!engine) throw new Error("LLM not loaded");
  const p = await getPrompts();
  const evText = evidence.map((e) => `[${e.evidence_id}] (${e.platform}, ${e.published_at || "undated"}, ${e.text_kind === "paraphrase" ? "researcher paraphrase" : "customer words"}, theme=${e.primary_theme}, repeat=${e.repeat_status}) "${e.raw_text.slice(0, 450)}"`).join("\n");
  const r = await engine.chat.completions.create({
    messages: [{ role: "system", content: p.assist }, { role: "user", content: `QUESTION: ${question}\nDATASET STATS: ${JSON.stringify(stats)}\nEVIDENCE:\n${evText}` }],
    temperature: 0.2, max_tokens: 600,
  });
  return { text: r.choices[0].message.content, model: state.llmId, prompt_version: p.assistVersion };
}

// Post-check of a generated answer: every cited id must be one of the retrieved items; every quoted excerpt must
// exist in the cited/retrieved text; every number must appear in the stats or evidence handed to the model.
export function checkAnswer(text, evidence, stats) {
  const ids = new Set(evidence.map((e) => e.evidence_id));
  const cited = [...text.matchAll(/\[(E[0-9A-F]{8})\]/g)].map((m) => m[1]);
  const badCites = [...new Set(cited.filter((c) => !ids.has(c)))];
  const quotes = [...text.matchAll(/"([^"]{12,240})"/g)].map((m) => m[1]);
  const corpus = evidence.map((e) => e.raw_text).join("\n");
  const badQuotes = quotes.filter((q) => !quoteVerified(q, corpus));
  const allowedNums = new Set((JSON.stringify(stats) + corpus).match(/\d+(\.\d+)?/g) || []);
  const badNums = [...new Set((text.match(/\b\d+(\.\d+)?%?/g) || []).map((n) => n.replace("%", "")).filter((n) => !allowedNums.has(n) && !/^E/.test(n)))];
  return { cited: [...new Set(cited)], badCites, badQuotes, badNums, uncited: cited.length === 0 };
}
