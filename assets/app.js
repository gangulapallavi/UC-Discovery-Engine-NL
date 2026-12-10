import { esc, toCSV, themesOf, agreement, microF1, wilson, pct, weightedScore } from "./core.js";
import * as AI from "./ai.js";
import * as Desk from "./desk.js";

// =============================================================== data
const D = {};
const FILES = ["taxonomy", "evidence", "stats", "opportunities", "survey", "run_log", "cleaning_stats", "corrections", "golden_set", "business_context", "golden_human_labels", "interviews", "golden_round1"];
async function loadData() {
  await Promise.all(FILES.map(async (f) => { try { D[f] = await fetch(`data/${f}.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)); } catch { D[f] = null; } }));
  if (!D.golden_human_labels?.labels) D.golden_human_labels = null;
  D.byId = Object.fromEntries(D.evidence.map((r) => [r.evidence_id, r]));
  D.themeLabel = { ...Object.fromEntries(D.taxonomy.themes.map((t) => [t.id, t.label])), ...PLAIN_THEMES };
  D.session = [];
}
// Plain-English names shown on screen. The data files keep their original ids.
const PLAIN_THEMES = {
  unrecognised_need: "Did not notice the next need", interval_uncertainty: "Not sure when to get it done again", no_continuity: "No follow-up after the job",
  same_professional: "Wants the same worker again", local_preference: "Likes a local person better", reactive_usage: "Books only when something breaks",
  choice_difficulty: "Hard to pick the right service", maintenance_visibility: "No record of home upkeep", trust_inconsistency: "Quality changes from visit to visit",
  convenience_value: "Easy and reliable (good)", price_perception: "Price feels high, or extra charges", support_resolution: "Help team did not fix the problem",
  availability_cancellation: "Late, cancelled or no free slot", app_experience: "Problems with the app or booking", safety_privacy: "Safety or bad behaviour",
  other_emergent: "Other",
};
const PLAIN_NEW = { property_damage: "Things got damaged", diagnosis_distrust: "Did not trust what the worker said was wrong", pro_initiated_off_app: "Worker asked to be booked outside the app" };
const REPO = "https://github.com/gangulapallavi/UC-Discovery-Engine-NL";
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const tl = (id) => (id?.startsWith("emergent:") ? PLAIN_NEW[id.slice(9)] || cap(id.slice(9).replace(/_/g, " ")) : D.themeLabel[id] || id);
const human = (s) => String(s ?? "unknown").replace(/_/g, " ");
const sorted = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
const RET_POS = ["completed_repeat", "intent_to_return"], RET_NEG = ["explicit_non_repeat", "intent_not_to_return"];
const $ = (s, el = document) => el.querySelector(s);
const sq = (re) => D.survey?.questions.find((q) => re.test(q.question));

// ----------------------------------------------------- global view state
const S = { cav: "bias", dview: "glance", vview: "score", sview: "used", scope: "core", bias: "collected", mix: JSON.parse(localStorage.getItem("ucde-mix") || "null"), stage: "service_delivery", seg: "return", oppView: "rank", pipe: 0, onlyDis: false };
const pool = () => (S.scope === "core" ? D.evidence.filter((r) => r.core) : D.evidence.filter((r) => r.ai_labelled && r.relevant !== false));

function targetMix() { return D.stats.bias?.population_histogram || S.mix; }
function weights(items) {
  const tgt = targetMix(); if (S.bias !== "adjusted" || !tgt) return null;
  const rated = items.filter((r) => r.rating >= 1 && r.rating <= 5), n = rated.length; if (!n) return null;
  const samp = [1, 2, 3, 4, 5].map((s) => rated.filter((r) => Math.round(r.rating) === s).length);
  const tot = tgt.reduce((a, b) => a + b, 0);
  return [1, 2, 3, 4, 5].map((s, i) => (samp[i] ? (tgt[i] / tot) / (samp[i] / n) : 0));
}
function wcount(items, f) {
  const w = weights(items), out = {};
  for (const r of items) { const k = r.rating >= 1 && r.rating <= 5 && w ? w[Math.round(r.rating) - 1] : 1; for (const x of [].concat(f(r) ?? [])) out[x] = (out[x] || 0) + k; }
  return out;
}
const fmt = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
const VAL = (t) => (t === "convenience_value" ? "praise" : ["trust_inconsistency", "support_resolution", "availability_cancellation", "app_experience", "safety_privacy", "price_perception"].includes(t) || t?.startsWith("emergent:") ? "problem" : "neutral");
const VCOL = { problem: "var(--problem)", praise: "var(--praise)", neutral: "var(--neutral)" };
const VLAB = { problem: "Problem", praise: "Good thing", neutral: "Need or habit" };

// ======================================================= UI helpers
function strength(n) { return `<span class="strength" aria-label="proof ${n} of 5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>`; }
function table(cols, rows) { return `<div class="tablewrap"><table><thead><tr>${cols.map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`; }
function bars(entries, { denom, act, unit = "items", color, suffix = "", max } = {}) {
  const m = max || Math.max(1e-9, ...entries.map((e) => e[1]));
  return `<div class="bars">${entries.map(([k, v, label, col]) => {
    const tip = `${label || k}: ${fmt(v)} ${unit}${denom ? ` of ${fmt(denom)} (${pct(v, denom)}%)` : ""}`;
    const inner = `<span>${esc(label || k)}</span><span class="track"><span class="fill" style="width:${(100 * v) / m}%;background:${col || color || "var(--neutral)"}"></span></span><span class="val">${fmt(v)}${suffix}${denom ? ` · ${pct(v, denom)}%` : ""}</span>`;
    return act ? `<button class="bar" data-act="${act}" data-key="${esc(k)}" title="${esc(tip)} (click for quotes)">${inner}</button>` : `<div class="bar" title="${esc(tip)}">${inner}</div>`; }).join("")}</div>`;
}
function highlight(text, quote) {
  const t = esc(text); if (!quote) return t; const q = esc(quote); const i = t.toLowerCase().indexOf(q.toLowerCase());
  return i < 0 ? t : t.slice(0, i) + "<mark>" + t.slice(i, i + q.length) + "</mark>" + t.slice(i + q.length);
}
function evCard(r, { labels = true } = {}) {
  if (!r) return "";
  const para = r.text_kind === "paraphrase";
  return `<article class="ev" id="ev-${r.evidence_id}">
    <div class="meta">${esc(PLATFORM_NAMES[r.platform] || human(r.platform))} · ${r.date_note ? `<span title="${esc(r.date_note)}">about ${esc(r.published_at)}</span>` : esc(r.published_at || "undated")}${r.rating ? ` · ${r.rating}★` : ""}${r.city_display && r.city_display !== "unknown" ? ` · ${esc(r.city_display)}` : ""}${r.source_url ? ` · <a href="${esc(r.source_url)}" target="_blank" rel="noopener noreferrer">source</a>` : ""}${para ? ` · <span title="The researcher's paraphrase of a public post, not the customer's own words">paraphrase</span>` : ""}${r.live ? ` · <span class="pill ai">live</span>` : ""}</div>
    <p class="quote ${para ? "para" : ""}">${highlight(r.raw_text, r.quote_verified ? r.supporting_quote : "")}</p>${r.translation_en ? `<p class="small muted"><span class="pill">English translation</span> ${esc(r.translation_en)}</p>` : ""}${r.platform === "youtube" && r.context ? `<p class="tiny faint">${esc(r.context)}</p>` : ""}
    ${labels && r.ai_labelled ? `<div><span class="pill ai">${esc(tl(r.primary_theme))}</span>${(r.secondary_themes || []).map((t) => `<span class="pill">${esc(tl(t))}</span>`).join("")}${r.emergent_theme ? `<span class="pill ai">new: ${esc(human(r.emergent_theme))}</span>` : ""}<span class="pill">${esc(human(r.repeat_status))}</span>${(r.alternatives || []).map((a) => `<span class="pill">went to: ${esc(human(a))}</span>`).join("")}${(r.contradicts_themes || []).map((a) => `<span class="pill bad">counter to: ${esc(tl(a))}</span>`).join("")}${r.validation_status === "corrected" ? `<span class="pill good">human-corrected</span>` : ""}</div>` : ""}</article>`;
}
let lastFocus;
function openDrawer(title, html) {
  lastFocus = document.activeElement;
  $("#drawer-title").textContent = title; $("#drawer-body").innerHTML = html;
  $("#drawer").classList.add("open"); $("#drawer").setAttribute("aria-hidden", "false"); $("#scrim").classList.add("open");
  $("#drawer .ghost").focus();
}
function closeDrawer() { $("#drawer").classList.remove("open"); $("#drawer").setAttribute("aria-hidden", "true"); $("#scrim").classList.remove("open"); lastFocus?.focus?.(); }
function quotesDrawer(title, items, note = "") {
  openDrawer(title, `<p class="small muted">${items.length} item${items.length === 1 ? "" : "s"}${note ? ". " + esc(note) : ""}</p>${items.length ? items.slice(0, 80).map((r) => evCard(r)).join("") : "<p class='muted'>No items.</p>"}${items.length > 80 ? "<p class='muted small'>First 80 shown. Download all from the footer.</p>" : ""}`);
}
function download(name, content, type = "text/plain") { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

AI.onStatus((st) => {
  const el = $("#ai-status"), parts = [];
  for (const [k, v] of Object.entries(st)) {
    const name = { embed: "Embeddings", nli: "Classifier", llm: "Language model" }[k];
    if (v.state === "loading") parts.push(`${name} <code>${esc(v.label)}</code> downloading to your browser… ${v.pct ?? 0}%<div class="progress"><div style="width:${v.pct ?? 0}%"></div></div>`);
    else if (v.state === "error") parts.push(`${name} failed: ${esc(v.error)} <button data-act="retry-${k}">Retry</button> <button data-act="hide-toast">Dismiss</button>`);
  }
  el.innerHTML = parts.join("<br>"); el.classList.toggle("show", parts.length > 0);
});

// ======================================================= sections
const SEC = {};

SEC.top = () => {
  const s = D.stats, c = pool(), months = Object.keys(s.by_month).filter((m) => m !== "undated").sort();
  const g = goldenSummary();
  const u = c.filter((r) => r.sentiment === "negative" || r.sentiment === "mixed"), share = (t) => Math.round(pct(u.filter((r) => themesOf(r).includes(t)).length, u.length));
  const who = sq(/who actually did the work/i), local = who?.counts?.["A local person I already knew"] ?? 0, ucw = who?.counts?.["Urban Company"] ?? 0;
  return `<section class="hero" id="top"><div class="wrap">
    <p class="eyebrow">Urban Company · what stops the next booking</p>
    <h1>People stop booking when a visit doesn't go as promised, and no one helps put it right.</h1>
    <p class="lede">Of ${u.length} unhappy comments, ${share("support_resolution")}% say no one solved their problem, ${share("trust_inconsistency")}% say the work was poor or uneven, and ${share("availability_cancellation")}% say the worker cancelled or didn't come. ${local ? `In our survey, the next job went to a local person they knew (${local}) about as often as to Urban Company (${ucw}).` : ""}</p>
    <div class="controls"><span class="small muted">Show</span>
      <div class="seg" role="group" aria-label="Which reviews"><button data-act="scope" data-v="core" aria-pressed="${S.scope === "core"}">Main services</button><button data-act="scope" data-v="all" aria-pressed="${S.scope === "all"}">All reviews</button></div>
      <span class="tiny faint">Main services leave out InstaHelp and Native products.</span></div>
    <details class="small faint" style="margin-top:12px"><summary>Which number is this about?</summary><p>The share of customers who book again within 90 days of their first booking in a month. Redos, warranty visits and refunded bookings don't count. This engine does not measure that number. It finds the reasons behind it, from what customers say.</p></details>
  </div></section>`;
};

// ---------------- Ask the Desk (right after the overview)
const DESK_SUGGEST = ["Summarise what the data says", "Why are people unhappy with Urban Company?", "What do people like about Urban Company?", "Why do people not book a second time?", "Why do happy customers not come back?", "Who do people call instead of Urban Company?", "What makes people need a service again?", "How are AC repair and cleaning different?", "Do people keep the same worker?", "Which ideas have the most proof?", "Can we trust this data?"];
const DESK = { answers: [], extra: {} };
SEC.desk = () => `<section class="block desk-block" id="desk"><div class="wrap">
  <p class="eyebrow">Research assistant</p>
  <h2>Evidence-backed answers to your research questions</h2>
  <p class="lede">Answers come from ${D.stats.n_relevant} online comments and ${D.survey?.n_responses} survey answers.</p>
  <div class="desk">
    <div id="desk-thread" class="desk-thread" aria-live="polite">${DESK.answers.length ? DESK.answers.map((a, i) => Desk.renderAnswer(a, i, DESK.extra[i])).join("") : `<div class="desk-empty"></div>`}</div>
    <div class="row desk-suggest">${DESK_SUGGEST.map((d) => `<button class="small" data-act="desk-ask" data-q="${esc(d)}">${esc(d)}</button>`).join("")}</div>
    <form class="desk-input" data-form="desk"><label for="desk-q" class="sr">Your question</label><input id="desk-q" autocomplete="off" placeholder="Type a question, e.g. why do people call a local person?" maxlength="300"><button class="primary" type="submit">Ask</button></form>
    <p class="small" style="margin:10px 0 0">Have your own comments to test? <a href="#lab">Analyse your data</a>.</p>
    <div class="row tiny faint" style="margin-top:8px"><label><input type="checkbox" id="desk-llm" ${AI.hasWebGPU() ? "" : "disabled"}> Also let an AI write the answer in its own words ${AI.hasWebGPU() ? "(big download, about 1 GB, only once)" : "(works only on a computer with Chrome or Edge)"}</label></div>
  </div>
</div></section>`;
async function deskAsk(qtext) {
  qtext = String(qtext || "").trim().slice(0, 300); if (qtext.length < 3) return;
  const a = Desk.answer(qtext); DESK.answers.push(a); const i = DESK.answers.length - 1;
  const th = $("#desk-thread"); th.querySelector(".desk-empty")?.remove(); th.insertAdjacentHTML("beforeend", Desk.renderAnswer(a, i));
  $(`#ans-${i}`).scrollIntoView({ block: "nearest", behavior: "smooth" });
  if ($("#desk-llm")?.checked) {
    const el = $(`#ans-${i}`); el.insertAdjacentHTML("afterbegin", `<p class="tiny faint" data-llm-wait>Loading the in-browser model to write this answer…</p>`);
    try { const r = await Desk.llmRewrite(a, AI.MODELS.llmOptions[0].id); DESK.extra[i] = r.html + `<details><summary class="small">Evidence view of the same answer</summary><p><strong>${esc(a.headline)}</strong> ${a.lead}</p><ul>${a.bullets.map((b) => `<li>${b}</li>`).join("")}</ul></details>`; el.outerHTML = Desk.renderAnswer(a, i, DESK.extra[i]); }
    catch (e) { el.querySelector("[data-llm-wait]").outerHTML = `<p class="tiny"><span class="pill bad">AI model unavailable: ${esc(e.message)}</span> The evidence view below is complete.</p>`; }
  }
}

// ---------------- Overview dashboard: everything at a glance, each panel opens its tab
const PLATFORM_NAMES = { youtube: "YouTube (copied by hand)", uc_company_hosted: "Urban Company website", trustpilot: "Trustpilot", reddit: "Reddit", complaint_forum: "Complaint forums", mouthshut: "MouthShut", justdial: "Justdial", app_store: "App Store", google_play: "Google Play", social: "Social media" };
// Ring chart: slices with a 2px gap, the total (or a word) in the middle, legend with values beside it.
function donut(parts, total, mid, sub) {
  const R = 54, C = 2 * Math.PI * R, live = parts.filter(([, v]) => v > 0); let at = 0;
  const arcs = live.map(([l, v, c]) => { const len = (v / total) * C, gap = live.length > 1 ? 2 : 0;
    const el = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${c}" stroke-width="22" stroke-dasharray="${Math.max(0, len - gap)} ${C}" stroke-dashoffset="${-at}" transform="rotate(-90 70 70)"><title>${esc(l)}: ${v} of ${total} (${pct(v, total)}%)</title></circle>`; at += len; return el; }).join("");
  return `<div class="donut"><svg viewBox="0 0 140 140" role="img" aria-label="${esc(parts.map(([l, v]) => `${l} ${v}`).join(", "))}">${arcs}<text x="70" y="68" text-anchor="middle" class="d-mid">${esc(mid)}</text><text x="70" y="86" text-anchor="middle" class="d-sub">${esc(sub || "")}</text></svg>
    <div class="legend col">${parts.map(([l, v, c]) => `<span><i style="background:${c}"></i>${esc(l)} <b>${v}</b> <em>${pct(v, total)}%</em></span>`).join("")}</div></div>`;
}
// Dumbbell: each row shows a share as collected (open dot) and after the star fix (filled dot).
function dumbbell(rows) {
  const x = (v) => (4 + 0.92 * v).toFixed(1) + "%";
  return `<div class="dumb">${rows.map(([l, a, b, col]) => `<div class="drow" title="${esc(l)}: ${a}% as collected, ${b}% after the star fix"><span>${esc(l)}</span>
    <span class="dtrack"><i class="dline" style="left:${x(Math.min(a, b))};width:${(0.92 * Math.abs(b - a)).toFixed(1)}%;background:${col}"></i><i class="dot open" style="left:${x(a)}"></i><i class="dot" style="left:${x(b)};background:${col}"></i></span>
    <span class="dval">${a}% → <b>${b}%</b></span></div>`).join("")}</div>
    <div class="legend"><span><i class="dot-l open"></i>As collected</span><span><i class="dot-l"></i>After the star fix</span></div>`;
}
function stack(parts, total) {
  return `<div class="stack" role="img" aria-label="${esc(parts.map(([l, v]) => `${l} ${v}`).join(", "))}">${parts.filter(([, v]) => v).map(([l, v, c]) => `<span style="flex:${v};background:${c}" title="${esc(l)}: ${v} of ${total}">${pct(v, total) >= 9 ? v : ""}</span>`).join("")}</div>
  <div class="legend">${parts.map(([l, v, c]) => `<span><i style="background:${c}"></i>${esc(l)} <b>${v}</b></span>`).join("")}</div>`;
}
SEC.dash = () => {
  const c = pool(), n = c.length, sent = wcount(c, (r) => r.sentiment), sTot = Object.values(sent).reduce((a, b) => a + b, 0);
  const ret = sq(/another Urban Company booking within the following 90/i)?.counts || {}, rN = Object.values(ret).reduce((a, b) => a + b, 0);
  const yes = (ret["Yes — a different core service category"] || 0) + (ret["Yes — same service category"] || 0), full = rN - (ret["The full 90 days have not passed yet"] || 0);
  const who = sq(/who actually did the work/i), any = wcount(c, themesOf), imp = sq(/which ONE improvement/i);
  const opps = D.opportunities.items.filter((o) => !o.rejected).sort((a, b) => (b.ratings.evidence_strength || 0) - (a.ratings.evidence_strength || 0) || b.n_support - a.n_support).slice(0, 3);
  const g = goldenSummary(), rs = wcount(c, (r) => RS_GROUP(r.repeat_status));
  const local = who?.counts?.["A local person I already knew"] ?? 0, ucw = who?.counts?.["Urban Company"] ?? 0;
  const topT = sorted(any)[0];
  const u = c.filter((r) => r.sentiment === "negative" || r.sentiment === "mixed"), uT = wcount(u, themesOf);
  const reasons = sorted(uT).filter(([k]) => k !== "convenience_value" && k !== "other_emergent").slice(0, 5);
  const sv = (re, k) => sq(re)?.counts?.[k] ?? 0, svN = (re) => sq(re)?.n_answered ?? 0;
  const keep = /relationship with the/i, next = /who actually did the work/i;
  const happyN = Math.round(sent.positive || 0), badN = Math.round(sent.negative || 0), midN = Math.round(sTot) - happyN - badN;
  const whoParts = who ? [["A local person they knew", local, "var(--problem)"], ["Urban Company", ucw, "var(--praise)"], ["Did it themselves", who.counts["I did it myself"] || 0, "var(--s4)"], ["Another app", who.counts["Another app / online platform"] || 0, "var(--s5)"], ["Building staff", who.counts["Society / building staff arranged someone"] || 0, "var(--neutral)"]] : [];
  const stageU = STAGES.map(([k, l]) => [k, u.filter((r) => r.journey_stage === k).length, l.replace(/^\d+\. /, "")]).filter(([, v]) => v);
  const CATL = { cleaning: "Cleaning", ac_appliance_repair: "AC and appliances", electrician_plumber_carpenter: "Electrician, plumber, carpenter", salon_beauty_spa: "Salon and spa", pest_control: "Pest control", water_purifier: "Water purifier", painting_waterproofing: "Painting" };
  const cats = Object.entries(CATL).map(([k, l]) => { const all = c.filter((r) => r.category === k); return [k, all.length, l, all.filter((r) => r.sentiment === "negative" || r.sentiment === "mixed").length]; }).filter(([, n]) => n >= 10).sort((a, b) => b[3] / b[1] - a[3] / a[1]);
  const VIEWS = {
    glance: ["At a glance", "Most comments are unhappy, and the next job often goes to a local person.", () => `<div class="glance">
      <div><h4>Mood of ${fmt(Math.round(sTot))} online comments</h4>${donut([["Unhappy", badN, "var(--problem)"], ["Mixed or unclear", midN, "var(--neutral)"], ["Happy", happyN, "var(--praise)"]], Math.round(sTot), pct(badN, sTot) + "%", "unhappy")}</div>
      <div><h4>Who did the next job (survey)</h4>${who ? donut(whoParts, whoParts.reduce((t, [, v]) => t + v, 0), String(local), "local person") : ""}</div>
      <div class="wide"><h4>Top reasons in ${fmt(u.length)} unhappy comments</h4>${bars(reasons.map(([k, v], i) => [k, v, tl(k), ["var(--problem)", "var(--s5)", "var(--s4)", "var(--neutral)", "var(--praise)"][i]]), { denom: u.length })}</div></div>`, "findings"],
    ret: ["Did they book again?", `${yes} of ${full} people (whose 90 days are over) booked again.`, () => stack([["Yes, other service", ret["Yes — a different core service category"] || 0, "var(--praise)"], ["Yes, same service", ret["Yes — same service category"] || 0, "color-mix(in srgb,var(--praise) 55%,var(--paper))"], ["No", ret["No"] || 0, "var(--problem)"], ["90 days not over", ret["The full 90 days have not passed yet"] || 0, "var(--ink-3)"], ["Not sure", ret["I’m not sure / can’t remember"] || 0, "var(--rule)"]], rN) + `<p class="tiny faint">From our survey of ${rN} people. People told us this themselves.</p>`, "segments"],
    who: ["Who did the next job?", `A local person they knew (${local}) got the next job about as often as Urban Company (${ucw}).`, () => (who ? bars(sorted(who.counts).filter(([k]) => !/Not applicable/.test(k)).slice(0, 5).map(([k, v]) => [k, v, k, k === "Urban Company" ? "var(--praise)" : /local/i.test(k) ? "var(--problem)" : "var(--neutral)"]), { denom: who.n_answered, unit: "people" }) : ""), "segments"],
    talk: ["What do people write about?", topT ? `"${tl(topT[0])}" comes up the most: ${fmt(topT[1])} of ${n} comments.` : "", () => bars(sorted(any).slice(0, 6).map(([k, v]) => [k, v, tl(k), VCOL[VAL(k)]]), { denom: n }) + `<div class="legend">${Object.entries(VLAB).map(([k, l]) => `<span><i style="background:${VCOL[k]}"></i>${l}</span>`).join("")}</div>`, "journey"],
    mood: ["Happy or unhappy?", `Most online comments are unhappy (${pct(sent.negative || 0, sTot)}%). Most don't say if the person booked again.`, () => `<p class="small muted" style="margin:0 0 4px">Mood of the comment</p>${stack([["Unhappy", Math.round(sent.negative || 0), "var(--problem)"], ["Mixed", Math.round((sent.mixed || 0) + (sent.neutral || 0) + (sent.unknown || 0)), "var(--s4)"], ["Happy", Math.round(sent.positive || 0), "var(--praise)"]], Math.round(sTot))}<p class="small muted" style="margin:16px 0 4px">Does the comment say they booked again?</p>${stack([["Booked again", Math.round(rs["Came back"] || 0), "var(--praise)"], ["Stopped", Math.round(rs["Stopped"] || 0), "var(--problem)"], ["Doesn't say", Math.round(rs["Can't tell"] || 0), "var(--rule)"]], n)}`, "caveats"],
    bias: ["Negativity check", "Online reviews lean unhappy. Giving each star rating its real share on Google Play flips the picture: praise rises, complaints shrink.", () => {
      const rated = c.filter((r) => r.rating >= 1 && r.rating <= 5), tgt = D.stats.bias?.population_histogram; if (!tgt || !rated.length) return "<p class='small muted'>The star mix is not available.</p>";
      const samp = [1, 2, 3, 4, 5].map((st) => rated.filter((r) => Math.round(r.rating) === st).length), T = tgt.reduce((a, b) => a + b, 0);
      const w = samp.map((n2, i) => (n2 ? tgt[i] / T / (n2 / rated.length) : 0)), wt = (r) => w[Math.round(r.rating) - 1], W = rated.reduce((t, r) => t + wt(r), 0);
      const share = (t) => [Math.round((100 * rated.filter((r) => themesOf(r).includes(t)).length) / rated.length), Math.round((100 * rated.filter((r) => themesOf(r).includes(t)).reduce((a, r) => a + wt(r), 0)) / W)];
      const th = ["convenience_value", "support_resolution", "price_perception", "trust_inconsistency", "availability_cancellation"];
      return dumbbell(th.map((t) => [tl(t), ...share(t), t === "convenience_value" ? "var(--praise)" : "var(--problem)"])) + `<p class="tiny faint">Based on the ${rated.length} comments with a star rating. Star mix from ${(T / 1e6).toFixed(1)} million Google Play ratings. This fixes the star mix only. It can't add people who never wrote.</p>`; }, "caveats"],
    stage: ["Where it goes wrong", stageU.length ? `Most unhappy comments are about the step "${stageU.slice().sort((a, b) => b[1] - a[1])[0][2].toLowerCase()}".` : "", () => bars(stageU.map(([k, v, l]) => [k, v, l, "var(--problem)"]), { denom: u.length }) + `<p class="tiny faint">Unhappy comments by step of the journey.</p>`, "journey"],
    service: ["By service", cats.length ? `${cats[0][2]} has the highest share of unhappy comments.` : "", () => cats.length ? bars(cats.map(([k, n2, l, bad]) => [k, Math.round((100 * bad) / n2), `${l} (${n2})`, "var(--problem)"]), { unit: "% unhappy", suffix: "%", max: 100 }) + `<p class="tiny faint">Share of unhappy comments per service. Only services with 10 or more comments.</p>` : "", "segments"],
    help: ["What would help?", "People picked help to find the right service, easy rebooking of a trusted worker, and a record of the work done.", () => (imp ? bars(sorted(imp.counts).filter(([k]) => !/^Other$/.test(k)).slice(0, 5).map(([k, v]) => [k, v, k, /None/.test(k) ? "var(--ink-3)" : "var(--s5)"]), { denom: imp.n_answered, unit: "people" }) : "") + `<p class="tiny faint">Survey. Price and discount options were not offered.</p>`, "opportunities"],
    ideas: ["Best-backed ideas", "These ideas have the most proof in the comments.", () => `<ol class="olist">${opps.map((o) => `<li><span class="oid">${esc(o.id)}</span> ${esc(o.hypothesis)} <span class="tiny faint">${o.n_support} comments · proof ${o.ratings.evidence_strength}/5</span></li>`).join("")}</ol>`, "opportunities"],
    src: ["Where is the data from?", `${n} comments from ${Object.keys(c.reduce((m, r) => ((m[r.platform] = 1), m), {})).length} websites, plus our survey.`, () => bars(sorted(c.reduce((m, r) => ((m[r.platform] = (m[r.platform] || 0) + 1), m), {})).slice(0, 6).map(([k, v], i) => [k, v, PLATFORM_NAMES[k] || cap(human(k)), ["var(--s5)", "var(--neutral)", "var(--praise)", "var(--s4)", "var(--problem)", "var(--ink-3)"][i]]), { denom: n }), "method"],
  };
  for (const k of ["mood", "who", "src", "talk", "ideas"]) delete VIEWS[k];
  const V = VIEWS[S.dview] || VIEWS.glance;
  return `<section class="block dash" id="dash"><div class="wrap">
    <div class="kpis">
      <div class="kpi k1"><b>${n}</b><span>online comments</span></div>
      <div class="kpi k2"><b>${D.survey?.n_responses ?? 0}</b><span>survey answers</span></div>
      <div class="kpi k3"><b>${yes} of ${full}</b><span>booked again in 90 days (survey)</span></div>
    </div>
    <div class="stages" role="group" aria-label="Pick a chart">${Object.entries(VIEWS).map(([k, v]) => `<button data-act="dview" data-v="${k}" aria-pressed="${S.dview === k}">${v[0]}</button>`).join("")}</div>
    <div class="panel big"><h3>${V[0]}</h3><p class="takeaway">${esc(V[1])}</p>${V[2]()}<a class="open" href="#${V[3]}">See more →</a></div>
  </div></section>`;
};

// ---------------- Interviews: a ready slot for real, consented interviews
const IV_RET = { yes_same: ["Came back, same category", "var(--praise)"], yes_different: ["Came back, other category", "color-mix(in srgb,var(--praise) 60%,var(--paper))"], yes: ["Came back", "var(--praise)"], no: ["Did not come back", "var(--problem)"], not_yet: ["90 days not over", "var(--ink-3)"], unsure: ["Not sure", "var(--rule)"] };
function ivQuotesHTML() {
  const items = D.interviews?.items || [];
  return items.map((r) => `<div class="ev"><div class="meta">${esc(r.interview_id)}${r.date ? " · " + esc(r.date) : ""} · ${esc(IV_RET[r.returned_90d]?.[0] || r.returned_90d)}${r.anchor_category ? " · " + esc(r.anchor_category) : ""}</div><p class="quote">“${esc(r.quote)}”</p>${r.researcher_note ? `<p class="small muted"><strong>Researcher note:</strong> ${esc(r.researcher_note)}</p>` : ""}${(r.themes || []).map((t) => `<span class="pill">${esc(D.themeLabel[t] || human(t))}</span>`).join("")}</div>`).join("");
}
function ivSource() {
  const iv = D.interviews || { items: [] }, items = iv.items || [], nI = new Set(items.map((r) => r.interview_id)).size;
  const guide = `<details><summary class="small">How to add interviews</summary><ol class="small">
      <li>Talk to 5 or 6 customers who booked in the last six months, some who booked again within 90 days and some who didn't.</li>
      <li>Fill the <a href="${REPO}/blob/main/templates/interviews_template.csv">template (CSV)</a>: one row per quote, exact words, consent "yes", no names.</li>
      <li>Send it over. The import removes names and contact details and rejects rows without consent or a real quote.</li></ol>
      <p class="small"><strong>Ask:</strong> What prompted your last booking? What did you expect after the job? Next time something needed doing, who did you call and why? Did you keep the professional's details, and use them? Have you been unsure which service a problem needed?</p></details>`;
  return `<h3 style="margin-top:22px">Survey and interviews</h3>
    <p class="small muted">${D.survey?.n_responses ?? 0} survey answers. We only show totals, never one person's answers. ${items.length ? `${nI} real, consented interview${nI === 1 ? "" : "s"} with ${items.length} quote${items.length === 1 ? "" : "s"}, names removed. <button class="link" data-act="iv-quotes">Read the interview quotes</button>` : "Interviews: none added yet. They will show here when they are done."}</p>
    `;
}

SEC.findings = () => {
  const c = pool(), w = weights(c);
  const sent = wcount(c, (r) => r.sentiment), neg = sent.negative || 0, tot = Object.values(sent).reduce((a, b) => a + b, 0);
  const noIssue = sq(/issues have you personally faced/i)?.counts?.["No issues faced"];
  const one = sq(/relationship with the professional/i), oneTime = one?.counts?.["They were a one-time provider; I did not keep their details"] ?? 0;
  const who = sq(/who actually did the work/i), local = who?.counts?.["A local person I already knew"] ?? 0, ucw = who?.counts?.["Urban Company"] ?? 0;
  const any = wcount(c, themesOf), top3 = sorted(any).filter(([k]) => VAL(k) === "problem").slice(0, 3);
  const canMix = !!targetMix();
  return `<section class="block" id="findings"><div class="wrap">
    <p class="eyebrow">Key insights</p>
    <h2>Three things we learned</h2>
    <p class="lede">Online, ${pct(neg, tot)}% of comments are unhappy${w ? " (after the star fix)" : ""}. But in our survey, ${noIssue ?? "?"} of ${D.survey?.n_responses ?? "?"} customers had no problem at all. Unhappy people write more online. People who just stop booking usually write nothing.</p>
    <div class="row" style="margin-bottom:8px">
      <div class="seg" role="group" aria-label="Bias view"><button data-act="bias" data-v="collected" aria-pressed="${S.bias === "collected"}">Raw count</button><button data-act="bias" data-v="adjusted" aria-pressed="${S.bias === "adjusted"}" ${canMix ? "" : "disabled"}>Star fix</button></div>
      <span class="small muted">${D.stats.bias ? "The star fix gives each star rating the same share it has on Google Play." : S.mix ? `Star fix uses your mix: ${S.mix.join(" / ")} (1★ to 5★). <button class="link" data-act="mix">Change</button>` : `The star fix needs the app store's star mix. It comes in after the app store data is collected. You can also <button class="link" data-act="mix">type one in</button>.`}</span>
    </div>
    ${w ? `<p class="tiny faint">Weight per star (1★ to 5★): ${w.map((x) => x.toFixed(2)).join(", ")}. Comments with no stars count as 1. This fixes the star mix only. It can't add people who never wrote.</p>` : ""}
    <div class="three" style="margin-top:28px">
      <div class="card"><h3>After the job, the link is lost</h3><p class="muted">${oneTime} of ${one?.n_answered ?? "?"} people kept no contact of the worker. For their next job, ${local} called a local person they knew, and ${ucw} used Urban Company. Online comments almost never talk about this moment.</p></div>
      <div class="card"><h3>People leave after a bad visit that isn't fixed</h3><p class="muted">Top complaints: ${top3.map(([k, v]) => `${esc(tl(k))} (${fmt(v)})`).join(", ")}. People who say they left usually had one bad visit, then poor help, and then went somewhere else.</p></div>
      <div class="card"><h3>Surprise: things got damaged</h3><p class="muted">${fmt(any["emergent:property_damage"] || 0)} comments say something at home was damaged, mostly during bathroom cleaning. We did not expect this. The AI found it. It makes people afraid to let a worker in again.</p></div>
    </div>
  </div></section>`;
};

const PIPE = () => {
  const cs = D.cleaning_stats || {}, s = D.stats, excl = Object.values(cs.exclusion_reasons || {}).reduce((a, b) => a + b, 0);
  const raw = Object.values(cs.per_source || {}).reduce((a, v) => a + (v.raw_count || 0), 0);
  const probs = D.evidence.filter((r) => (r.label_problems || []).length).length;
  return [
    ["Gather", `${raw} rows`, "We collect public comments from app stores, review sites, complaint sites, Reddit and YouTube. Company reports and news are kept in a separate list.", `Your sheet and YouTube comments were copied by hand from public pages. Google Play and App Store reviews were collected by our tool on GitHub. We never use pages that need a login.`],
    ["Clean up", `${excl} removed`, "We keep only the last 18 months. We remove very short comments and copies. We hide phone numbers, emails, booking numbers and names.", `Each removed row has a reason (${esc(Object.entries(cs.exclusion_reasons || {}).map(([k, v]) => `${human(k)} ${v}`).join(", "))}). A person checked the hiding rules and fixed two of them.`],
    ["Label", `${s.n_labelled} done`, "AI reads each comment and fills in a fixed form: the step of the journey, did they book again, what went wrong, who else they used, and a short quote.", "The AI must not guess. If a comment doesn't say they left, we don't count it as leaving. City only counts if the comment says it."],
    ["Check", `${s.n_quote_verified} quotes OK`, "Code checks that every label is allowed, and that each quote is really in the comment, word for word.", `Code fixed ${probs} AI answers (for example, a city that the comment never named).`],
    ["Find topics", `${Object.keys(s.emergent).length} new topics`, "We count topics, and let new ones appear that we didn't plan for.", `The AI found new topics: ${Object.keys(s.emergent).map((k) => PLAIN_NEW[k] || human(k)).join(", ")}. A person chose which ones to keep.`],
    ["Rank ideas", `${D.opportunities.items.filter((o) => !o.rejected).length} ideas`, "Code counts how many comments support or go against each idea, and from how many websites.", "A person scores the rest. Ideas about price are dropped, because the case doesn't allow them."],
    ["Test", D.golden_human_labels ? "done" : "20 comments", "A person labels 20 comments without seeing the AI's answers. Then we compare.", "The person's labels are locked first. Then the AI's labels are shown. Each real mistake is written down."],
  ];
};
SEC.method = () => {
  const p = PIPE(), cur = p[S.pipe];
  return `<section class="block" id="method"><div class="wrap">
    <p class="eyebrow">Pipeline</p>
    <h2>How we went from comments to ideas</h2>
    <div class="pipe" role="group" aria-label="Pipeline steps">${p.map((x, i) => `<button data-act="pipe" data-i="${i}" aria-pressed="${i === S.pipe}"><span class="n">0${i + 1}</span><span class="t">${x[0]}</span><span class="c">${x[1]}</span></button>`).join("")}</div>
    <div class="card pipe-detail"><div><h4>AI or code</h4><p>${cur[2]}</p></div><div><h4>Person</h4><p>${cur[3]}</p></div></div>
  </div></section>`;
};

// ---------------- Sources: what we used, and what we could not get (and why)
const GAPS = [
  ["Reddit (automatic)", "Our GitHub tool asked Reddit and got nothing back. Reddit often blocks requests from cloud servers.", "Only the Reddit posts already in your sheet are used."],
  ["YouTube (automatic)", "The tool needs a free key from Google. It is not set up yet.", "Comments you copied by hand are used. Add the key (Step 2b) to collect more."],
  ["Instagram, Facebook and X", "You must log in to read comments, and their rules don't allow programs to collect them.", "You can copy comments by hand into the template."],
  ["LinkedIn", "Login needed, and its rules don't allow collecting posts.", "Copy by hand if you find useful posts."],
  ["Google Maps reviews", "Google's rules don't allow copying reviews in bulk. Its official tool shows only 5 reviews per place.", "Copy by hand if needed."],
  ["Trustpilot, MouthShut, complaint sites (automatic)", "Their rules don't allow automatic collection, so we didn't write a tool for them.", "The posts you copied into your sheet are used."],
  ["News sites", "The news search returned nothing. News also tells us about the company, not customers in their own words.", "Company and news notes you collected are kept in a separate list."],
  ["Older Google Play reviews", "Google Play gives the newest reviews first. We got about 2 months, not the full 18.", "Run the collection again later to add more months."],
  ["WhatsApp and society groups", "These are private chats.", "Never collected, on purpose."],
  ["The Urban Company app (logged in)", "The brief does not allow it.", "Not used."],
];
const SRC_USED = (s, cs) => {
  const ps = cs.per_source || {}, raw = (id) => ps[id]?.raw_count ?? 0, kept = (id) => ps[id]?.eligible_count ?? 0;
  return [
    ["Your feedback sheet", "good", "Used", "Posts you copied from Trustpilot, complaint sites, MouthShut, Justdial, Reddit, the Urban Company site and app stores.", `${raw("S10_RESEARCHER_V5")} rows, ${kept("S10_RESEARCHER_V5")} kept, all used`],
    ["Google Play", "warn", "Some", "Collected by our GitHub tool from the public review page. Newest reviews only.", `${raw("S01_PLAY")} pulled, ${kept("S01_PLAY")} kept, a fair sample used`],
    ["App Store", "warn", "Some", "Collected by our GitHub tool from Apple's public feed, which stops at 500.", `${raw("S02_APPSTORE")} pulled, ${kept("S02_APPSTORE")} kept, a fair sample used`],
    ["YouTube", "warn", "Some", "Comments you copied by hand from customers' cleaning videos. Names removed, Hindi translated.", `${raw("S09_YOUTUBE_MANUAL")} copied, ${kept("S09_YOUTUBE_MANUAL")} kept, all used`],
    ["Your survey", "good", "Used", "Google Form answers. We show totals only, never one person's answers.", `${D.survey?.n_responses ?? 0} people`],
  ];
};
SEC.sources = () => {
  const s = D.stats, cs = D.cleaning_stats || {}, used = SRC_USED(s, cs);
  return `<section class="block" id="sources"><div class="wrap">
    <p class="eyebrow">Data sources</p>
    <h2>Where the comments come from</h2>
    <div class="tiles">
      <div class="tile"><b>${used.length}</b><span>sources used</span></div>
      <div class="tile"><b>${fmt(s.n_items)}</b><span>comments kept</span></div>
      <div class="tile"><b>${fmt(s.n_labelled)}</b><span>used in the study</span></div>
      <div class="tile"><b>${GAPS.length}</b><span>known gaps</span></div>
    </div>
    <div class="seg" role="group" aria-label="Sources view" style="margin:16px 0 14px"><button data-act="sview" data-v="used" aria-pressed="${S.sview === "used"}">What we used</button><button data-act="sview" data-v="gaps" aria-pressed="${S.sview === "gaps"}">What we couldn't get</button><button data-act="sview" data-v="other" aria-pressed="${S.sview === "other"}">Company notes and interviews</button></div>
    ${S.sview === "gaps" ? `<ul class="ledger">${GAPS.map(([n, why, now]) => `<li><span class="pill bad">Not gathered</span><div><b>${esc(n)}</b><p class="small muted">${esc(why)}</p><p class="tiny">${esc(now)}</p></div></li>`).join("")}</ul>
      <p class="tiny faint">We never log in, never get around a block, and never collect private chats.</p>`
    : S.sview === "other" ? `<div class="grid g2"><div><h3>What the company and news say</h3>
        <p class="small muted">${D.business_context?.items?.length ?? 0} company reports and news items. Kept apart from customer comments.</p>
        <details><summary class="small">See the list</summary><ul class="small">${(D.business_context?.items || []).map((b) => `<li>${esc(b.source_label)}: ${esc((b.text || "").slice(0, 140))}${b.url ? ` <a href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">link</a>` : ""}</li>`).join("")}</ul></details></div>
        <div>${ivSource()}</div></div>`
    : `<ul class="ledger">${used.map(([n, k, st, how, cnt]) => `<li><span class="pill ${k}">${st}</span><div><b>${esc(n)}</b><p class="small muted">${esc(how)}</p><p class="tiny">${esc(cnt)}</p></div></li>`).join("")}</ul>
      <p class="small">${s.n_labelled} of the ${s.n_items} kept comments are used: all from your sheet and YouTube, plus a fair random sample of new store reviews with the same star mix. ${s.by_text_kind.paraphrase || 0} comments in your sheet are short summaries, not the customer's own words. They are marked everywhere.</p>`}
    <details class="small"><summary>Download the data</summary><div class="row" style="gap:8px;margin-top:8px"><button class="small" data-act="x-ev">All comments (CSV)</button><button class="small" data-act="x-evj">All comments (JSON)</button><button class="small" data-act="x-opp">Ideas (CSV)</button><button class="small" data-act="x-stats">Numbers (JSON)</button><button class="small" data-act="x-slide">One-page summary</button></div></details>
  </div></section>`;
};

// ---------------- eight discovery questions
const UNMET = [["Talk to a real person when it goes wrong", /phone|human|reach/i], ["Know the fix will last", /last|warranty|assurance|working outcome|repair will/i], ["Know what I'm booking", /scope|combined|right service|option/i], ["Same worker, or a record of past work", /professional|cleaner|history|follow-up|knows my home/i], ["Check the work was really done", /verify|completion/i]];
function unmetGroups(c) { const g = {}; for (const r of c) for (const u of r.unmet_needs || []) { const k = (UNMET.find(([, re]) => re.test(u)) || ["Other"])[0]; (g[k] = g[k] || new Set()).add(r.evidence_id); } return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, [...v]])); }
function QUESTIONS() {
  const c = pool(), count = (f) => c.filter(f);
  const ids = (arr, k = 6) => arr.slice(0, k).map((r) => r.evidence_id);
  const svbars = (q) => (q ? bars(sorted(q.counts).map(([k, v]) => [k, v, k]), { denom: q.n_answered, unit: "people", color: "var(--s5)" }) : "");
  const need = sq(/did your household need another home service/i), next = sq(/what happened the next time/i), who = sq(/who actually did the work/i), rel = sq(/relationship with the professional/i), why = sq(/did not give to Urban Company/i), choose = sq(/strongest reason you would choose/i), improve = sq(/which ONE improvement/i);
  const post = count((r) => r.journey_stage === "post_service"), trig = wcount(c, (r) => r.need_trigger), alts = c.filter((r) => (r.alternatives || []).length);
  const leavers = c.filter((r) => RET_NEG.includes(r.repeat_status)), stayers = c.filter((r) => RET_POS.includes(r.repeat_status));
  const top = (g) => sorted(wcount(g, themesOf)).slice(0, 3).map(([k, v]) => `${tl(k)} (${fmt(v)})`).join(", ");
  return [
    { q: "What do people expect after the job is done?", s: 3, a: "That the fix lasts, and that someone helps if it doesn't.", body: `<p>${post.length} comments talk about the time after a visit. Most say a problem came back, or a promised follow-up never came. For example: an AC leaking again in a month, a washing machine problem back in 15 days, a pest control visit missed twice. People rarely say what they expect when things go well. We learn it when things go wrong.</p>`, ids: ids(post.filter((r) => themesOf(r).some((t) => ["support_resolution", "trust_inconsistency", "no_continuity"].includes(t)))) },
    { q: "How do people notice they need a service again?", s: 1, a: "Mostly when something breaks, when they move, or before a festival. Planned upkeep is rarely mentioned.", body: `<p>Reasons named online: ${sorted(trig).map(([k, v]) => `${human(k)} ${fmt(v)}`).join(", ") || "none"}. That is very little, because people rarely write about this moment. The survey shows that needs do come up: in the 90 days after the booking, ${(need?.counts?.["Yes, one other need"] || 0) + (need?.counts?.["Yes, two or more needs"] || 0)} of ${need?.n_answered} people needed another service.</p>${svbars(need)}<p class="small muted">We don't know enough here. Ask this in interviews.</p>`, ids: ids(c.filter((r) => (r.need_trigger || []).length)) },
    { q: "Who do they call for the next job?", s: 3, a: "Often a local person they already know. In the survey, Urban Company got the next job only about half the time.", body: `<p>Survey: who did the most recent other job?</p>${svbars(who)}<p>${alts.length} online comments name someone else they used: ${sorted(wcount(alts, (r) => r.alternatives)).map(([k, v]) => `${human(k)} ${fmt(v)}`).join(", ")}.</p>`, ids: ids(alts) },
    { q: "In their words, why do they book again, or not?", s: 4, a: "They leave after a bad visit that nobody fixes. They stay when the work is good every time and they trust the team.", body: `<p>People who say they stopped (${leavers.length}) talk most about: ${top(leavers)}. People who came back (${stayers.length}) talk about: ${top(stayers)}.</p><p>Survey: the top reasons for picking a provider were ${sorted(choose?.counts || {}).slice(0, 3).map(([k, v]) => `"${k}" (${v})`).join(", ")}.</p>`, ids: ids([...leavers, ...stayers]) },
    { q: "What else do they use instead?", s: 2, a: "Local repair people, brand service centres, people their neighbours suggest, other apps, and sometimes the same worker outside the app.", body: `<p>One customer says a repair worker gave his own number "to book the next visit outside the app". Another says everyone in their building uses the same person. Survey: why they gave a job to someone else:</p>${svbars(why)}`, ids: ids(alts.concat(c.filter((r) => r.emergent_theme === "pro_initiated_off_app"))) },
    { q: "How are people who come back different from those who don't?", s: 2, a: "People who come back still complain, mostly that quality is dropping. People who leave talk about one broken promise and poor help after it.", body: `<p>Only ${leavers.length + stayers.length} of ${c.length} comments clearly say if they came back. So this is a hint, not proof. People who come back talk about habits, like regular bathroom cleaning or a yearly AC service. So not everyone books only when something breaks.</p><p>Survey: what happened the next time a need came up:</p>${svbars(next)}`, ids: ids(stayers.concat(leavers), 8) },
    { q: "Is it different by service, city, family type or how they found the app?", s: 2, a: "Cleaning: damage and work not done fully. Repairs: wrong idea of the problem, and problems that come back. Too few comments name a city or family type to compare.", body: (() => { const cats = ["cleaning", "ac_appliance_repair", "salon_beauty_spa"].map((k) => [k, c.filter((r) => r.category === k)]); return `<p>${cats.map(([k, g]) => `<strong>${cap(human(k))}</strong> (${g.length}): ${top(g)}`).join("<br>")}</p><p class="small muted">Only ${D.stats.city_known} comment names a city. Family type (${D.stats.household_known}) and how they found the app (${D.stats.channel_known}) are almost never written. Most survey people live in Bengaluru with older family members.</p>`; })(), ids: ids(c.filter((r) => r.emergent_theme === "diagnosis_distrust" || r.emergent_theme === "property_damage")) },
    { q: "What needs keep coming up, and why don't happy customers come back?", s: 2, a: "Talking to a real person, knowing the fix will last, and getting the same worker again. Happy people who don't come back rarely write online.", body: (() => { const g = unmetGroups(c); return `${bars(sorted(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length]))).map(([k, v]) => [k, v, k]), { unit: "comments" })}<p>Only ${D.stats.satisfied_non_returners.length} online comment is from a happy customer who did not come back. The survey helps: ${rel?.counts?.["They were a one-time provider; I did not keep their details"] ?? "?"} people kept no contact of the worker. The changes they picked most:</p>${svbars(improve)}`; })(), ids: ids(c.filter((r) => (r.unmet_needs || []).length)) },
  ];
}
SEC.questions = () => `<section class="block" id="questions"><div class="wrap">
  <p class="eyebrow">Research questions</p>
  <h2>Our 8 research questions, with short answers</h2>
  <p class="lede">Proof is scored 1 to 5. Survey numbers come from ${D.survey?.n_responses} people, so they are a small sample.</p>
  <div class="grid">${QUESTIONS().map((x, i) => `<details class="qcard"><summary><span class="qn">${i + 1}</span><span><span class="qq">${esc(x.q)}</span><div class="qa">${strength(x.s)}${esc(x.a)}</div></span><span class="chev" aria-hidden="true">⌄</span></summary>
    <div class="qbody">${x.body}${x.ids.length ? `<h3 style="margin-top:18px;font-size:16px">Real comments</h3>${x.ids.map((id) => evCard(D.byId[id], { labels: false })).join("")}` : ""}</div></details>`).join("")}</div>
</div></section>`;

// ---------------- journey explorer
const STAGES = [["booking", "1. Booking"], ["service_delivery", "2. During the visit"], ["service_completion", "3. Work finished"], ["support", "4. Asking for help"], ["post_service", "5. Days after"], ["need_recognition", "6. New need"], ["consideration", "7. Picking who to call"]];
SEC.journey = () => {
  const c = pool(), inStage = c.filter((r) => r.journey_stage === S.stage);
  const counts = wcount(inStage, themesOf), n = Object.values(wcount(inStage, () => "x"))[0] || 0;
  const entries = sorted(counts).map(([k, v]) => [k, v, tl(k), VCOL[VAL(k)]]);
  return `<section class="block" id="journey"><div class="wrap">
    <p class="eyebrow">Customer journey</p>
    <h2>From booking to the next need: what goes right and wrong</h2>
    <div class="stages" role="group" aria-label="Journey stage">${STAGES.map(([id, l]) => `<button data-act="stage" data-v="${id}" aria-pressed="${S.stage === id}">${l}<span class="k">${c.filter((r) => r.journey_stage === id).length}</span></button>`).join("")}</div>
    <div class="row" style="justify-content:space-between"><div class="legend">${Object.entries(VLAB).map(([k, l]) => `<span><i style="background:${VCOL[k]}"></i>${l}</span>`).join("")}</div>
      <div class="seg" role="group" aria-label="Bias view"><button data-act="bias" data-v="collected" aria-pressed="${S.bias === "collected"}">Raw count</button><button data-act="bias" data-v="adjusted" aria-pressed="${S.bias === "adjusted"}" ${targetMix() ? "" : "disabled title='Needs the app store star mix (see Main points)'"}>Star fix</button></div></div>
    ${inStage.length < 8 ? `<div class="gapnote">Only ${inStage.length} comment${inStage.length === 1 ? "" : "s"} here. ${["need_recognition", "consideration"].includes(S.stage) ? "People rarely write about this moment online. The survey and interviews tell us more. Try Ask the Desk." : "Few comments does not mean nothing happens."}</div>` : ""}
    ${entries.length ? bars(entries, { denom: n, act: "theme-quotes" }) : ""}
    <p class="tiny faint" style="margin-top:12px">${n ? `${fmt(n)} comments here${weights(inStage) ? " (with star fix)" : ""}. One comment can have more than one topic.` : ""}</p>
  </div></section>`;
};

// ---------------- who's different
function outcome(r) { if (RET_POS.includes(r.repeat_status)) return "Booked again"; if (RET_NEG.includes(r.repeat_status)) return (r.alternatives || []).length ? "Went elsewhere" : "Stopped"; return "Doesn't say"; }
const OUT = ["Booked again", "Stopped", "Went elsewhere", "Doesn't say"], OCOL = ["var(--praise)", "var(--problem)", "var(--s5)", "var(--rule)"];
SEC.segments = () => {
  const c = pool();
  const groups = {
    return: { label: "Happy vs unhappy", g: [["Happy (or mixed)", c.filter((r) => ["positive", "mixed"].includes(r.sentiment))], ["Unhappy", c.filter((r) => r.sentiment === "negative")]] },
    type: { label: "Regular vs repair", g: [["Regular: cleaning, salon, pest control", c.filter((r) => ["cleaning", "salon_beauty_spa", "pest_control"].includes(r.category))], ["Repair: AC, machines, electrician, plumber, carpenter", c.filter((r) => ["ac_appliance_repair", "electrician_plumber_carpenter"].includes(r.category))]] },
    cat: { label: "By service", g: sorted(c.reduce((m, r) => ((m[r.category] = (m[r.category] || 0) + 1), m), {})).filter(([, v]) => v >= 4).map(([k]) => [cap(human(k)), c.filter((r) => r.category === k)]) },
    off: { label: "Used someone else", g: [["Names someone else they used", c.filter((r) => (r.alternatives || []).length)], ["Names no one else", c.filter((r) => !(r.alternatives || []).length)]] },
  };
  const G = groups[S.seg];
  const row = ([name, items]) => { const oc = OUT.map((o) => items.filter((r) => outcome(r) === o).length); return `<div class="bar" title="${esc(name)}: ${OUT.map((o, i) => `${o} ${oc[i]}`).join(", ")}"><span>${esc(name)}</span><span class="track">${oc.map((v, i) => (v ? `<span class="fill" style="width:${(100 * v) / Math.max(1, items.length)}%;background:${OCOL[i]};border-radius:0"></span>` : "")).join("")}</span><span class="val">n=${items.length}</span></div>`; };
  const themeRows = [...new Set(G.g.flatMap(([, it]) => it.flatMap(themesOf)))].map((t) => [t, ...G.g.map(([, it]) => it.filter((r) => themesOf(r).includes(t)).length)]).sort((a, b) => b.slice(1).reduce((x, y) => x + y, 0) - a.slice(1).reduce((x, y) => x + y, 0)).slice(0, 8);
  return `<section class="block" id="segments"><div class="wrap">
    <p class="eyebrow">Segments</p>
    <h2>Compare groups of customers</h2>
    <p class="lede">Most comments don't say if the person booked again. We never count silence as leaving.</p>
    <div class="seg" role="group" aria-label="Segment" style="margin-bottom:18px">${Object.entries(groups).map(([k, v]) => `<button data-act="seg" data-v="${k}" aria-pressed="${S.seg === k}">${v.label}</button>`).join("")}</div>
    <div class="legend">${OUT.map((o, i) => `<span><i style="background:${OCOL[i]}"></i>${o}</span>`).join("")}</div>
    <div class="bars">${G.g.map(row).join("")}</div>
    <h3 style="margin-top:34px">Top topics in each group</h3>
    ${table(["Topic", ...G.g.map(([n, it]) => `${esc(n)} <span class="faint">(n=${it.length})</span>`)], themeRows.map(([t, ...v]) => [esc(tl(t)), ...v.map((x, i) => `${x} <span class="faint">${pct(x, G.g[i][1].length) ?? 0}%</span>`)]))}
    <details style="margin-top:30px"><summary><strong>What online comments miss: neighbours and the "local person"</strong></summary>
    <p class="muted">Tips from neighbours, building WhatsApp groups and the local repair person happen offline. Only ${c.filter((r) => (r.alternatives || []).some((a) => ["neighbour_or_society_referral", "whatsapp_or_society_group", "local_provider"].includes(a))).length} online comments mention them. The survey shows more:</p>
    <div class="grid g2">${[sq(/who actually did the work/i), sq(/relationship with the professional/i)].filter(Boolean).map((q) => `<div class="card"><h3 style="font-size:17px">${esc(q.question)}</h3>${bars(sorted(q.counts).map(([k, v]) => [k, v, k]), { denom: q.n_answered, unit: "people", color: "var(--s5)" })}</div>`).join("")}</div></details>
  </div></section>`;
};

// ---------------- opportunities
const LK = "ucde-opp-v2";
const DIM_NAMES = { evidence_strength: "Proof in the data", retention_relevance: "Helps people book again", customer_value: "Good for the customer", customer_control: "Can be done on the customer side", feasibility: "Easy to build" };
const dimName = (k) => DIM_NAMES[k] || cap(human(k));
let W, R;
function oppState() { if (W) return; const s = JSON.parse(localStorage.getItem(LK) || "null"); W = s?.w || { ...D.opportunities.weights }; R = s?.r || {}; D.opportunities.items.forEach((o) => { R[o.id] = R[o.id] || { ...o.ratings }; R[o.id].evidence_strength = o.ratings.evidence_strength; }); }
const saveOpp = () => localStorage.setItem(LK, JSON.stringify({ w: W, r: R }));
SEC.opportunities = () => {
  oppState();
  const dims = ["retention_relevance", "customer_value", "customer_control", "feasibility"];
  const items = D.opportunities.items.filter((o) => !o.rejected).map((o) => ({ ...o, ws: weightedScore(R[o.id], W), eq: weightedScore(R[o.id], Object.fromEntries(Object.keys(W).map((k) => [k, 0.2]))) }));
  const ranked = [...items].sort((a, b) => (b.ws.score ?? -1) - (a.ws.score ?? -1) || b.n_support - a.n_support);
  const eqRank = [...items].sort((a, b) => (b.eq.score ?? -1) - (a.eq.score ?? -1) || b.n_support - a.n_support).map((o) => o.id);
  const rated = items.some((o) => dims.some((d) => R[o.id][d]));
  const views = { rank: "Ranked list", mech: "How each idea helps", unmet: "Needs not met" };
  let body = "";
  if (S.oppView === "rank") body = `
    <details class="card" id="weights" style="margin-bottom:18px" ${S.wOpen ? "open" : ""}><summary class="small"><strong>Change what matters most</strong> · proof ${Math.round(W.evidence_strength * 100)}%, book again ${Math.round(W.retention_relevance * 100)}%, customer ${Math.round(W.customer_value * 100)}%, customer side ${Math.round(W.customer_control * 100)}%, easy ${Math.round(W.feasibility * 100)}%</summary>
      <div style="margin-top:14px;display:grid;gap:8px">${Object.keys(W).map((k) => `<div class="slider"><label for="w-${k}">${dimName(k)}</label><input id="w-${k}" type="range" min="0" max="0.6" step="0.05" value="${W[k]}" data-w="${k}"><span class="num">${Math.round(W[k] * 100)}%</span></div>`).join("")}</div>
      <p class="tiny faint">Score = each rating × its weight, added up, out of 100. <button class="link" data-act="reset-w">Reset</button></p>
      ${table(["What", "How to score (1 low, 3 medium, 5 high)"], Object.entries(D.opportunities.anchors).map(([k, v]) => [dimName(k), esc(v)]))}</details>
    ${rated ? "" : `<div class="callout small" style="border-left-color:var(--accent-2)">Right now only <strong>proof</strong> has a score. It comes from the data. Give each idea a score for the other four to finish the ranking. Your scores are saved in this browser.</div>`}
    <div class="card" style="padding:4px 22px">${ranked.map((o, i) => `<div class="opp"><div class="rank">${i + 1}</div><div>
      <div><strong>${o.id}</strong> ${esc(o.hypothesis)} ${o.emergent ? `<span class="pill ai">found by AI</span>` : ""}</div>
      <div class="small muted" style="margin-top:4px">${strength(o.ratings.evidence_strength || 0)} ${o.n_support} of ${o.n_eligible} comments · ${Object.keys(o.source_diversity).length} websites · ${o.counter_ids.length} against · <button class="link" data-act="opp-quotes" data-id="${o.id}" data-k="supporting_ids">read support</button>${o.counter_ids.length ? ` · <button class="link" data-act="opp-quotes" data-id="${o.id}" data-k="counter_ids">read against</button>` : ""}</div>
      ${o.constraint_note ? `<div class="tiny" style="color:var(--warn);margin-top:4px">${esc(o.constraint_note)}</div>` : ""}
      <div class="rates">${dims.map((d) => `<label class="tiny">${dimName(d)} <select data-rate="${o.id}" data-dim="${d}"><option value="">–</option>${[1, 2, 3, 4, 5].map((v) => `<option ${R[o.id][d] === v ? "selected" : ""}>${v}</option>`).join("")}</select></label>`).join("")}</div></div>
      <div class="score num">${o.ws.score ?? "–"}<div class="tiny faint">${o.ws.complete ? "all scored" : `${o.ws.scored.length} of 5 scored`} · rank ${eqRank.indexOf(o.id) + 1} if all count the same</div></div></div>`).join("")}</div>`;
  else if (S.oppView === "mech") body = `<div class="grid g2">${ranked.map((o) => `<div class="card"><p class="eyebrow">${o.id} · ${esc(human(o.journey_stage))}</p><h3>${esc(o.hypothesis)}</h3><p class="muted">${esc(o.retention_mechanism)}</p><p class="small">${o.n_support} for, ${o.counter_ids.length} against. Did the supporters book again? ${esc(sorted(o.repeat_mix).map(([k, v]) => `${human(k)} ${v}`).join(", "))}.</p></div>`).join("")}</div>`;
  else { const g = unmetGroups(pool()); body = `<p class="muted">Needs the AI found in the comments.</p>${bars(sorted(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length]))).map(([k, v]) => [k, v, k]), { act: "unmet-quotes" })}`; }
  return `<section class="block" id="opportunities"><div class="wrap">
    <p class="eyebrow">Opportunities</p>
    <h2>Ideas that could bring people back</h2>
    <p class="lede">Each idea is a guess to test, not a fact. "Proof" comes from the data. The other scores are a person's ratings. The total only says what to look at first.</p>
    <div class="seg" role="group" aria-label="Opportunity view" style="margin-bottom:20px">${Object.entries(views).map(([k, v]) => `<button data-act="oppview" data-v="${k}" aria-pressed="${S.oppView === k}">${v}</button>`).join("")}</div>
    ${body}
  </div></section>`;
};

SEC.caveats = () => `<section class="block" id="caveats"><div class="wrap">
    <p class="eyebrow">Bias and limits</p>
    <h2>What to keep in mind</h2>
    <div class="seg" role="group" aria-label="Limits view" style="margin:14px 0 18px"><button data-act="cav" data-v="bias" aria-pressed="${S.cav === "bias"}">Why the data leans negative</button><button data-act="cav" data-v="limits" aria-pressed="${S.cav === "limits"}">What we can't know yet</button></div>
    ${S.cav === "bias" ? SEC.bias() : SEC.limits()}
  </div></section>`;
SEC.bias = () => {
  const s = D.stats, c = pool();
  return `<div class="grid g3" id="bias">
      <div class="card"><h3>Unhappy people write more</h3><p class="muted">${pct(c.filter((r) => r.sentiment === "negative").length, c.length)}% of comments are unhappy. On Google Play, ${pct(s.bias?.population_histogram?.[4] || 0, (s.bias?.population_histogram || [1]).reduce((a, b) => a + b, 0))}% of all star ratings are 5 stars, but only ${pct(s.bias?.sample_histogram?.[4] || 0, s.bias?.n_rated || 1)}% of our rated comments are. The "star fix" button balances this.</p></div>
      <div class="card"><h3>Quiet leavers write nothing</h3><p class="muted">Only ${s.satisfied_non_returners.length} ${s.satisfied_non_returners.length === 1 ? "comment is" : "comments are"} from a happy customer who did not come back. No fix can add people who never write. The survey and interviews help here.</p></div>
      <div class="card"><h3>Details are missing</h3><p class="muted">Comments rarely say family type or how they found the app. Where a city is named, it is mostly Bengaluru. We count comments, not people. One person may write more than once.</p></div>
    </div>`;
};

// ---------------- validation
const GK = "ucde-golden-r2", GK1 = "ucde-golden-v2"; // round 2 (now) and round 1 (before) answers in this browser
// Round 1 "before" score: saved file first, else the answers still in this browser.
function round1() {
  const set = D.golden_round1; if (!set) return null;
  const loc = JSON.parse(localStorage.getItem(GK1) || "null");
  const labels = set.labels || (loc?.frozen ? loc.labels : null); if (!labels) return null;
  const rows = set.items.map((g) => ({ g, h: labels[g.item_id] || {}, a: D.byId[g.evidence_id] || {} })).filter((x) => x.h.repeat_status);
  if (!rows.length) return null;
  const fp = G_FIELDS.map(([, lab, f]) => [lab, Math.round((100 * rows.filter(({ h, a }) => f(h, a)).length) / rows.length)]);
  return { n: rows.length, fp, all: Math.round((100 * rows.reduce((t, { h, a }) => t + G_FIELDS.filter(([, , f]) => f(h, a)).length, 0)) / (rows.length * 4)) };
}
const RULES = `<details class="rules" open><summary><strong>Rules</strong> (the AI follows the same ones)</summary><ul class="small">
  <li><b>Booked again?</b> "Booked again" if they say they used it more than once or will use it again ("regular customer", "will book again"). "Stopped" if they say they quit or won't use it ("uninstalled", "never again", "switched to", or telling others "don't use it"). Anything else is "unknown". A bad review alone is not "Stopped".</li>
  <li><b>Sentiment</b> comes from the words, not the stars. Positive: only good. Negative: only bad. Mixed: one good and one bad thing. Neutral: neither.</li>
  <li><b>Primary theme</b> is what most of the comment is about. Only praise: "Easy and reliable (good)". Price or fees: price. Late, cancelled or no slot: cancellations. Customer care or refund: help team. Bad or rude work: quality. App, OTP or payment problem: app.</li>
  <li><b>Secondary themes</b>: only other topics the words clearly name. Most short comments have none.</li>
  <li><b>Alternatives</b>: only if they say they used someone else instead. Comparing is not using.</li></ul></details>`;
// Why the lock button is off: say how many comments still need all three picks.
const gLeft = (done, n) => done >= n ? "All " + n + " done. You can lock them now." : `${done} of ${n} done. The button turns on when every comment has Repeat status, Primary theme and Sentiment picked.`;
const gload = () => JSON.parse(localStorage.getItem(GK) || '{"labels":{},"frozen":false}');
const gsave = (g) => localStorage.setItem(GK, JSON.stringify(g));
const gRows = (labels) => D.golden_set.items.map((g) => ({ g, h: labels[g.item_id] || {}, a: D.byId[g.evidence_id] || {} }));
function gMetrics(labels) {
  const rows = gRows(labels).filter((x) => x.h.repeat_status); if (!rows.length) return null;
  const single = Object.fromEntries(["repeat_status", "primary_theme", "sentiment"].map((f) => [f, agreement(rows.map(({ h, a }) => ({ human: h[f], ai: a[f] })))]));
  const multi = { secondary_themes: microF1(rows.map(({ h, a }) => ({ human: h.secondary_themes, ai: a.secondary_themes }))), alternatives: microF1(rows.map(({ h, a }) => ({ human: h.alternatives, ai: a.alternatives }))) };
  return { n: rows.length, single, multi, ci: Object.fromEntries(Object.entries(single).map(([f, s]) => [f, wilson(s.matched, s.evaluated)])) };
}
function goldenLabels() { return D.golden_human_labels?.labels || (gload().frozen ? gload().labels : null); }
function goldenSummary() { const l = goldenLabels(), m = l && gMetrics(l); if (!m) return null; const t = Object.values(m.single).reduce((a, s) => [a[0] + s.matched, a[1] + s.evaluated], [0, 0]); return { headline: `${pct(t[0], t[1])}%`, m }; }
// ---- AI evidence log
const RS_GROUP = (v) => (["completed_repeat", "intent_to_return"].includes(v) ? "Came back" : ["explicit_non_repeat", "intent_not_to_return"].includes(v) ? "Stopped" : "Can't tell");
const RS_CATS = ["Came back", "Stopped", "Can't tell"], RS_SHOW = { "Came back": "Booked again", Stopped: "Stopped", "Can't tell": "Doesn't say" };
const sameSet = (x, y) => { const A = [...new Set(x || [])].sort(), B = [...new Set(y || [])].sort(); return A.length === B.length && A.every((v, i) => v === B[i]); };
const G_FIELDS = [["primary_theme", "Main topic", (h, a) => h.primary_theme === a.primary_theme], ["repeat_status", "Booked again?", (h, a) => RS_GROUP(h.repeat_status) === RS_GROUP(a.repeat_status)], ["sentiment", "Happy or not", (h, a) => h.sentiment === a.sentiment], ["alternatives", "Who else they used", (h, a) => sameSet(h.alternatives, a.alternatives)]];
function kappa(pairs, cats) {
  const n = pairs.length; if (!n) return null;
  const po = pairs.filter(([h, a]) => h === a).length / n;
  const pe = cats.reduce((s, c) => s + (pairs.filter(([h]) => h === c).length / n) * (pairs.filter(([, a]) => a === c).length / n), 0);
  return pe === 1 ? null : (po - pe) / (1 - pe);
}
function failCards(rows) {
  const out = [];
  const rs = rows.filter(({ h, a }) => RS_GROUP(h.repeat_status) !== RS_GROUP(a.repeat_status));
  const over = rs.filter(({ h, a }) => RS_GROUP(a.repeat_status) !== "Can't tell" && RS_GROUP(h.repeat_status) === "Can't tell");
  const under = rs.filter(({ h, a }) => RS_GROUP(a.repeat_status) === "Can't tell" && RS_GROUP(h.repeat_status) !== "Can't tell");
  if (over.length) out.push([over.length, "AI saw a return or exit that wasn't there", `In ${over.length} comment${over.length > 1 ? "s" : ""}, the AI said "booked again" or "stopped", but you said the comment doesn't say.`, over[0]]);
  if (under.length) out.push([under.length, "AI missed a return or exit", `In ${under.length} comment${under.length > 1 ? "s" : ""}, you saw that the person came back or left, but the AI missed it.`, under[0]]);
  const th = rows.filter(({ h, a }) => h.primary_theme !== a.primary_theme);
  if (th.length) { const inTags = th.filter(({ h, a }) => (a.secondary_themes || []).includes(h.primary_theme)).length; out.push([th.length, "AI picked a different main topic", `${th.length} times the main topic was different. In ${inTags} of them, your topic was still in the AI's other topics.`, th[0]]); }
  const al = rows.filter(({ h, a }) => !sameSet(h.alternatives, a.alternatives));
  if (al.length) out.push([al.length, "AI got \"who else they used\" wrong", `In ${al.length} comment${al.length > 1 ? "s" : ""}, the AI's list (local person, other app and so on) was not the same as yours.`, al[0]]);
  const used = new Set();
  return out.slice(0, 3).map(([n, t, d, ex], i) => {
    const pool = [over, under, th, al].find((arr) => arr.includes(ex)) || [ex];
    const pick = pool.find((r) => !used.has(r.g.item_id)) || ex; used.add(pick.g.item_id); return [n, t, d, pick];
  });
}
SEC.validation = () => {
  const g = gload(), labels = goldenLabels(), m = labels && gMetrics(labels), themeIds = D.taxonomy.themes.map((t) => t.id);
  const done = Object.values(g.labels).filter((l) => l.repeat_status && l.primary_theme && l.sentiment).length;
  const sel = (name, vals, cur, lab = human) => `<label class="field tiny">${cap(human(name))}<select data-g="${name}"><option value="">choose</option>${vals.map((v) => `<option value="${v}" ${cur === v ? "selected" : ""}>${esc(lab(v))}</option>`).join("")}</select></label>`;
  const multi = (name, vals, cur, lab = human) => `<details class="tiny" style="margin-top:6px"><summary>${cap(human(name))}${cur?.length ? `: ${cur.length} chosen` : ""}</summary>${vals.map((v) => `<label style="margin-right:12px"><input type="checkbox" data-g="${name}" value="${v}" ${(cur || []).includes(v) ? "checked" : ""}> ${esc(lab(v))}</label>`).join("")}</details>`;
  const guard = D.evidence.filter((r) => (r.label_problems || []).length);
  const cs = D.cleaning_stats || {}, read = Object.values(cs.per_source || {}).reduce((t, x) => t + (x.raw_count || 0), 0), st = D.stats;
  const tagged = D.evidence.filter((r) => r.primary_theme).length, run = (D.run_log || []).slice(-1)[0];
  const rows = m ? gRows(labels).filter((x) => x.h.repeat_status) : [];
  const nG = D.golden_set.items.length;
  // golden card
  const dots = m ? rows.map(({ g: it, h, a }) => { const k = G_FIELDS.filter(([, , f]) => f(h, a)).length; return `<span class="gdot k${k}" title="${esc(it.item_id)}: ${k} of 4 answers matched">${k}</span>`; }).join("") : Array.from({ length: nG }, (_, i) => `<span class="gdot empty" title="Comment ${i + 1}: waiting for your label">?</span>`).join("");
  const fieldPct = G_FIELDS.map(([, lab, f]) => [lab, m ? Math.round((100 * rows.filter(({ h, a }) => f(h, a)).length) / rows.length) : null]);
  const all = m ? Math.round((100 * rows.reduce((t, { h, a }) => t + G_FIELDS.filter(([, , f]) => f(h, a)).length, 0)) / (rows.length * 4)) : null;
  const k = m ? kappa(rows.map(({ h, a }) => [RS_GROUP(h.repeat_status), RS_GROUP(a.repeat_status)]), RS_CATS) : null;
  const hbar = (lab, v, strong) => `<div class="gbar ${strong ? "all" : ""}"><span>${strong ? `<strong>${lab}</strong>` : lab}</span><i><b style="width:${v ?? 0}%"></b></i><em>${v === null ? "–" : v + "%"}</em></div>`;
  const r1 = round1();
  const before = `<div class="card before"><h3>Round 1 (before)</h3>${r1 ? `<p class="small muted">${r1.n} harder comments, labelled before the shared rules existed.</p>${r1.fp.map(([l, v]) => hbar(l, v)).join("")}${hbar("All answers", r1.all, true)}${D.golden_round1.labels ? "" : `<p class="tiny"><button class="link" data-act="g-json1">Download round 1 answers</button></p>`}` : `<p class="small muted">Round 1 answers are not saved on this page yet.</p>`}</div>`;
  const golden = `<div class="card">
    <h3>${D.golden_set.round === 2 ? "Round 2 (now)" : "Test"}: person vs AI on ${nG} comments</h3>
    <div class="gdots">${dots}</div>
    <p class="small muted">${m ? `Each circle is one comment. The number shows how many of 4 answers the AI got the same as the person. The AI's answers were locked on ${esc(D.golden_set.built_at.slice(0, 10))}, before the person started.` : `Each circle will be one comment. It will show how many of 4 answers the AI got the same as the person. <strong>Waiting for the person's labels.</strong> The AI's answers were locked on ${esc(D.golden_set.built_at.slice(0, 10))}.`}</p>
    ${fieldPct.map(([l, v]) => hbar(l, v)).join("")}${hbar("All answers", all, true)}
    <p class="small muted" style="margin-top:10px">Fair match score for "Booked again?": <strong>${k === null ? "–" : k.toFixed(2)}</strong> (it removes lucky matches; above 0.6 is good).${m ? ` With only ${rows.length} comments, this is a rough number.` : ""}</p>${m ? (() => { const lo = fieldPct.slice().sort((x, y) => x[1] - y[1])[0]; return `<p class="small" style="margin-top:6px"><strong>Biggest gap: ${esc(lo[0])} (${lo[1]}%).</strong> ${lo[0] === "Booked again?" ? "The AI only marks it when the words say so. The person often read it from the tone." : ""}</p>`; })() : ""}</div>`;
  const cell = (h, a) => rows.filter((r) => RS_GROUP(r.h.repeat_status) === h && RS_GROUP(r.a.repeat_status) === a).length;
  const matrix = `<div class="card">
    <h3>"Booked again?": where person and AI agree</h3>
    <div class="cm"><span class="cm-corner small">Person ↓ / AI →</span>${RS_CATS.map((c) => `<span class="cm-h">${RS_SHOW[c]}</span>`).join("")}
    ${RS_CATS.map((h) => `<span class="cm-h row">${RS_SHOW[h]}</span>${RS_CATS.map((a) => { const v = m ? cell(h, a) : null; return `<span class="cm-c ${v === null ? "empty" : h === a ? (v ? "agree" : "") : v ? "dis" : ""}">${v === null ? "–" : v}</span>`; }).join("")}`).join("")}</div>
    <p class="small muted">${m ? "Green boxes: same answer. Red boxes: different answers." : "This fills in after the person locks their labels."} "Booked again" includes "I will book again". "Stopped" includes "I won't book again".</p></div>`;
  // where it failed
  const fc = m ? failCards(rows) : [];
  const failed = m ? (fc.length ? `<div class="grid g3">${fc.map(([n, t, d, ex]) => `<div class="card fail"><b class="big">${n}</b><h4>${esc(t)}</h4><p class="small muted">${esc(d)}</p><blockquote class="small">“${esc(ex.g.text.slice(0, 260))}${ex.g.text.length > 260 ? "…" : ""}”<span class="tiny faint">${esc(ex.g.item_id)} · ${esc(human(ex.g.platform))} · person: ${esc(human(ex.h.repeat_status))}, ${esc(tl(ex.h.primary_theme))} · AI: ${esc(human(ex.a.repeat_status))}, ${esc(tl(ex.a.primary_theme))}</span></blockquote></div>`).join("")}</div>` : `<p class="muted">The person and the AI agreed on everything.</p>`) : `<div class="card empty-state"><p class="muted small">This fills in after the person's test. It will show the 3 most common AI mistakes, each with a real comment. Until then it stays empty, so nothing is made up.</p></div>`;
  // corrections (real only)
  const corr = [
    guard.length && [`Removed: cities the comments never named`, `In ${guard.length} comments, the AI added a city from our own notes. A code rule changed them back to "unknown".`, `Comments ${guard.map((r) => r.evidence_id).join(", ")}. Now we only use a city if the customer wrote it.`],
    [`Removed: ${cs.exclusion_reasons?.outside_window ?? 0} comments older than 18 months`, `${read} rows read, ${st.n_items} kept. ${cs.exclusion_reasons?.too_short_low_information ?? 0} more were too short to use.`, `We keep comments from ${esc(cs.window_start || "")} onwards. Old problems may already be fixed.`],
    [`Fixed: the privacy rule hid normal words`, `The rule for booking numbers changed "Booking cancelled" into "[booking-id]". Now a booking number must have a digit in it.`, `A test checks this rule. Phone numbers, emails and real booking numbers are still hidden.`],
    [`Fixed: names in the comments`, `Some comments started with the writer's name or named a worker. Now we remove them.`, `A test checks everything we publish.`],
    [`Fixed: survey answers with commas were split`, `An answer like "Pricing, billing or payment transparency" was counted as two answers.`, `Now the pieces are joined back, so survey counts are right.`],
    [`Removed: price as an idea`, `The data shows people talk about price (O12). But the case doesn't allow price changes.`, `We still show it, but it is not ranked.`],
    [`Removed: made-up interviews`, `One interview file had practice conversations, not real ones.`, `We don't count, quote or show any of it. Real interviews will be added later.`],
    ...(D.corrections || []).map((c) => [`Human correction ${esc(c.correction_id)}: ${esc(c.reason)}`, `${esc(c.evidence_id)}: ${esc(JSON.stringify(c.original_ai_output))} → ${esc(JSON.stringify(c.human_correction))}`, esc(c.prompt_or_workflow_change || "")]),
  ].filter(Boolean);
  // labelling form or item table
  const form = m ? `<details class="more"><summary>+ See all ${rows.length} test comments</summary>
      <label class="small"><input type="checkbox" data-act="only-dis" ${S.onlyDis ? "checked" : ""}> Show only where they differ</label>
      ${table(["#", "Comment", "Person", "AI"], rows.filter(({ h, a }) => !S.onlyDis || G_FIELDS.some(([, , f]) => !f(h, a))).map(({ g: it, h, a }) => [it.item_id, `<span class="small">${esc(it.text.slice(0, 150))}…</span>`, `<span class="small">${esc(human(h.repeat_status))} · ${esc(tl(h.primary_theme))} · ${esc(h.sentiment)}</span>`, `<span class="small">${esc(human(a.repeat_status))} · ${esc(tl(a.primary_theme))} · ${esc(a.sentiment)}</span>`]))}
      <p class="tiny faint"><button class="link" data-act="g-csv">Download the comparison (CSV)</button> · <button class="link" data-act="g-json">Download the person's labels</button></p></details>`
    : `<details class="more" open><summary>+ Label the ${nG} test comments yourself (${done} of ${nG} done)</summary>
      ${RULES}<p class="muted small">Label each comment using only its own words. Don't look at the AI's answers first. When all ${nG} are done, lock them to see the result.</p>
      ${D.golden_set.items.map((it) => { const cur = g.labels[it.item_id] || {}; const ok = cur.repeat_status && cur.primary_theme && cur.sentiment; return `<div class="ev ${ok ? "" : "todo"}" data-item="${it.item_id}"><div class="meta">${it.item_id} · ${esc(human(it.platform))}${it.text_kind === "paraphrase" ? " · paraphrase" : ""} ${ok ? `<span class="pill good">labelled</span>` : ""}</div><p class="quote">${esc(it.text)}</p>
        <div class="row">${sel("repeat_status", D.taxonomy.repeat_status, cur.repeat_status)}${sel("primary_theme", themeIds, cur.primary_theme, tl)}${sel("sentiment", D.taxonomy.sentiment, cur.sentiment)}</div>
        ${multi("secondary_themes", themeIds, cur.secondary_themes, tl)}${multi("alternatives", D.taxonomy.alternatives, cur.alternatives)}</div>`; }).join("")}
      <div class="row" style="margin-top:18px"><button class="primary" data-act="freeze" ${done < nG ? "disabled" : ""}>Lock my labels and show the AI's</button><span class="small muted" id="g-left">${gLeft(done, nG)}</span><button data-act="g-template">Use a spreadsheet instead</button><button class="ghost" data-act="g-reset">Clear</button></div></details>`;
  return `<section class="block" id="validation"><div class="wrap">
    <p class="eyebrow">AI evidence log</p>
    <h2>Can we trust the AI? Our checks</h2>
    <div class="tiles">
      <div class="tile"><b>${read || st.n_items}</b><span>rows read</span></div>
      <div class="tile"><b>${st.n_items}</b><span>kept after clean-up</span></div>
      <div class="tile"><b>${tagged}</b><span>labelled by AI${run ? ` (${esc(run.prompt_version)})` : ""}</span></div>
      <div class="tile"><b>${st.n_quote_verified}/${st.n_core}</b><span>quotes found in the real comment</span></div>
    </div>
    <div class="seg" role="group" aria-label="AI evidence log view" style="margin:20px 0 16px"><button data-act="vview" data-v="score" aria-pressed="${S.vview === "score"}">Person vs AI test</button><button data-act="vview" data-v="fails" aria-pressed="${S.vview === "fails"}">Where the AI went wrong</button><button data-act="vview" data-v="fixes" aria-pressed="${S.vview === "fixes"}">Fixes we made (${corr.length})</button></div>
    ${S.vview === "score" ? `<div class="grid g2">${golden}${before}</div><div class="grid g2" style="margin-top:14px">${matrix}</div>${form}` : S.vview === "fails" ? failed : `
    <ol class="corr">${corr.map(([t, d, more]) => `<li><details><summary><span><strong>${t}</strong><span class="small muted">${d}</span></span><span class="det">More →</span></summary><p class="small">${more}</p></details></li>`).join("")}</ol>
    `}
  </div></section>`;
};

SEC.limits = () => `<div class="grid g2" id="limits">
    <div class="card"><h3>What we can't know yet</h3><ul class="muted">
      <li>Online comments can't tell us how many people book again, or how common a problem is.</li>
      <li>We kept ${D.stats.n_items} comments and used a fair sample of ${D.stats.n_labelled}. The other ${D.stats.n_unlabelled} are counted but not used yet.</li>
      <li>Reddit and news gave no new comments this time. YouTube has only the comments you copied by hand. Instagram, X, LinkedIn and Google Maps can't be collected by a program. See <a href="#sources">Sources</a>.</li>
      <li>${D.stats.by_text_kind.paraphrase || 0} comments are short summaries, not the customer's own words.</li>
      <li>Very few comments talk about noticing a new need or picking who to call.</li>
      <li>The survey is small, people answered it themselves, and most live in Bengaluru.</li></ul></div>
    <div class="card"><h3>Next: talk to 5 or 6 real customers</h3><ul class="muted">
      <li>Pick people who booked in the last six months, using more than one service. Include some who did <em>not</em> book again.</li>
      <li>Ask: "The last time something at home needed fixing after your Urban Company visit, who did you call? Why?"</li>
      <li>Ask: "What did you keep from the visit: a number, a bill, a name? Did you use it?"</li>
      <li>Ask: "Did a visit ever damage something, or not last? What did you do next time?"</li>
      <li>Note how many times they booked, and if 90 days have passed.</li></ul></div>
  </div>`;

// ---------------- lab
const LAB = { rows: null, cols: [], map: {}, results: null, step: 0, view: 0, bias: "none", coreOnly: true, model: "zeroshot", mix: [20, 20, 20, 20, 20] };
const LSTEPS = ["Read", "Clean up", "Label", "Check", "Topics", "Ideas", "Next"];
const ALIASES = { text: ["text", "review", "content", "comment", "feedback", "body", "raw_text", "raw text", "response", "summary (paraphrased)"], date: ["published_at", "date", "at", "created_at", "timestamp"], rating: ["rating", "score", "stars", "rating (1-5)"], url: ["url", "link", "source_url"], service: ["service", "category"] };
const guess = (cols, n) => { const low = cols.map((c) => c.toLowerCase().trim()); for (const x of n) { const i = low.indexOf(x); if (i >= 0) return cols[i]; } return ""; };
SEC.lab = () => `<section class="block" id="lab"><div class="wrap">
  <p class="eyebrow">Analyse your data</p>
  <h2>Test the tool with your own comments</h2>
  <p class="lede">Add a file, or paste comments (one on each line). It all runs on your device. Nothing is sent anywhere. Your results are marked <span class="pill ai">live</span> and kept apart from our data.</p>
  <div class="grid g2">
    <div><div class="drop" id="drop"><p><strong>Drag a file here</strong> or <label for="file" style="color:var(--accent-2);text-decoration:underline;cursor:pointer">pick one</label></p><input id="file" type="file" accept=".csv,.xlsx,.xls,.json,.txt" hidden><p class="tiny faint">CSV, Excel, JSON or text. Up to 300 rows.</p></div>
      <label for="paste" style="display:block;margin-top:12px">Or paste comments (one on each line)</label><textarea id="paste"></textarea>
      <div id="lab-map"></div></div>
    <div class="card">
      <label class="field">AI model<select id="lab-model"><option value="zeroshot">Small AI (about 90 MB, works in most browsers)</option>${AI.MODELS.llmOptions.map((m) => `<option value="${m.id}" ${AI.hasWebGPU() ? "" : "disabled"}>${esc(m.label)}${AI.hasWebGPU() ? "" : ": needs a computer with Chrome or Edge"}</option>`).join("")}</select></label>
      <fieldset style="border:0;padding:0;margin:14px 0"><legend class="small muted">Star fix</legend>
        <label class="small"><input type="radio" name="lb" value="none" checked> No fix</label><br>
        <label class="small"><input type="radio" name="lb" value="ref" ${targetMix() ? "" : "disabled"}> Use the app store's star mix ${targetMix() ? "" : "(not ready yet)"}</label><br>
        <label class="small"><input type="radio" name="lb" value="custom"> My own star mix (%):</label> ${[1, 2, 3, 4, 5].map((s, i) => `<input aria-label="${s} star %" class="mixin" data-i="${i}" type="number" min="0" max="100" value="${LAB.mix[i]}" style="width:62px">`).join("")}</fieldset>
      <label class="small"><input type="checkbox" id="lab-core" checked> Main services only (leave out InstaHelp and Native)</label>
      <div class="row" style="margin-top:16px"><button class="primary" data-act="lab-run">Start</button></div></div>
  </div>
  <div id="lab-out"></div>
</div></section>`;
async function readFile(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext === "json") { const j = JSON.parse(await file.text()); return Array.isArray(j) ? j : j.items || j.data || []; }
  if (ext === "txt") return (await file.text()).split(/\n+/).map((t) => ({ text: t }));
  if (ext === "csv") { const P = (await import("https://cdn.jsdelivr.net/npm/papaparse@5.5.3/+esm")).default; return P.parse(await file.text(), { header: true, skipEmptyLines: true }).data; }
  const X = await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm"); const wb = X.read(await file.arrayBuffer()); const sh = wb.SheetNames.find((n) => /raw|data|review/i.test(n)) || wb.SheetNames[0]; return X.utils.sheet_to_json(wb.Sheets[sh], { defval: "" });
}
function labLoad(rows) {
  LAB.rows = rows.slice(0, 300); LAB.cols = Object.keys(rows[0] || {});
  LAB.map = Object.fromEntries(Object.keys(ALIASES).map((k) => [k, guess(LAB.cols, ALIASES[k])]));
  $("#lab-map").innerHTML = `<p class="small" style="margin-top:12px"><strong>${LAB.rows.length}</strong> rows read${rows.length > 300 ? " (first 300 kept)" : ""}. Check the columns:</p><div class="row">${Object.keys(ALIASES).map((k) => `<label class="field tiny">${k}<select data-map="${k}"><option value="">(none)</option>${LAB.cols.map((c) => `<option ${LAB.map[k] === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>`).join("")}</div>`;
}
async function labRun() {
  const out = $("#lab-out");
  if (!LAB.rows) { const t = $("#paste").value.split(/\n+/).map((x) => x.trim()).filter(Boolean); if (!t.length) { out.innerHTML = `<p class="muted" style="margin-top:16px">Add a file or paste some reviews first.</p>`; return; } labLoad(t.map((x) => ({ text: x }))); }
  if (!LAB.map.text) { out.innerHTML = `<p class="pill bad">Choose the column that holds the review text.</p>`; return; }
  LAB.model = $("#lab-model").value; LAB.bias = document.querySelector('input[name="lb"]:checked').value; LAB.coreOnly = $("#lab-core").checked;
  const res = { read: LAB.rows.length, rejected: [], kept: [] };
  const seen = new Set(D.evidence.map((r) => r.raw_text.toLowerCase().replace(/[^a-z0-9]/g, "")));
  LAB.rows.forEach((r, i) => {
    let t = String(r[LAB.map.text] ?? "").trim();
    const svc = LAB.map.service ? String(r[LAB.map.service] || "") : "";
    if (t.split(/\s+/).length < 6) return res.rejected.push([i + 1, "under 6 words"]);
    if (LAB.coreOnly && /insta ?help|native/i.test(svc + " " + t.slice(0, 60))) return res.rejected.push([i + 1, "InstaHelp or Native (not core)"]);
    const key = t.toLowerCase().replace(/[^a-z0-9]/g, ""); if (seen.has(key)) return res.rejected.push([i + 1, "duplicate"]); seen.add(key);
    let n = 0; t = t.replace(/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, () => (n++, "[phone]")).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, () => (n++, "[email]"));
    const rt = LAB.map.rating ? parseFloat(r[LAB.map.rating]) : NaN;
    res.kept.push({ evidence_id: "L" + String(D.session.length + res.kept.length + 1).padStart(4, "0"), raw_text: t.slice(0, 4000), redactions: n, rating: rt >= 1 && rt <= 5 ? rt : null, published_at: LAB.map.date ? String(r[LAB.map.date]).slice(0, 10) : null, source_url: LAB.map.url && /^https?:\/\//.test(r[LAB.map.url]) ? r[LAB.map.url] : null, platform: "your file", text_kind: "verbatim", live: true });
  });
  LAB.results = res; LAB.step = 1; LAB.view = 0; renderLab();
  if (!res.kept.length) return;
  try { if (LAB.model === "zeroshot") await AI.loadNLI(); else await AI.loadLLM(LAB.model); }
  catch (e) { res.error = e.message; LAB.step = 2; renderLab(); return; }
  LAB.step = 2;
  for (const [i, it] of res.kept.entries()) {
    const p = $("#lab-progress"); if (p) p.textContent = `Tagging ${i + 1} of ${res.kept.length}…`;
    try { Object.assign(it, LAB.model === "zeroshot" ? await AI.classifyZeroShot(it.raw_text, D.taxonomy) : await AI.classifyLLM(it.raw_text, D.taxonomy, it), { ai_labelled: true }); }
    catch (e) { it.error = e.message; }
  }
  D.session.push(...res.kept.filter((r) => r.ai_labelled));
  LAB.step = 3; LAB.view = 2; renderLab();
}
function labWeights(items) {
  const mix = LAB.bias === "ref" ? targetMix() : LAB.bias === "custom" ? LAB.mix : null; if (!mix) return null;
  const rated = items.filter((r) => r.rating), n = rated.length; if (!n) return null;
  const samp = [1, 2, 3, 4, 5].map((s) => rated.filter((r) => Math.round(r.rating) === s).length), tot = mix.reduce((a, b) => a + b, 0) || 1;
  return [1, 2, 3, 4, 5].map((s, i) => (samp[i] ? (mix[i] / tot) / (samp[i] / n) : 0));
}
function renderLab() {
  const r = LAB.results, out = $("#lab-out"); if (!r) return;
  const tagged = r.kept.filter((x) => x.ai_labelled), w = labWeights(tagged);
  const wc = (f) => { const o = {}; for (const x of tagged) { const k = x.rating && w ? w[Math.round(x.rating) - 1] : 1; for (const v of [].concat(f(x) ?? [])) o[v] = (o[v] || 0) + k; } return o; };
  const panels = [
    () => `<h3>1 · Read</h3><p>${r.read} rows read. Text taken from the column: <strong>${esc(LAB.map.text)}</strong>.</p>`,
    () => `<h3>2 · Clean up</h3><p>${r.kept.length} kept, ${r.rejected.length} removed, ${r.kept.reduce((a, x) => a + x.redactions, 0)} phone numbers or emails hidden.</p>${r.rejected.length ? table(["Row", "Reason"], r.rejected.slice(0, 30).map(([a, b]) => [a, esc(b)])) : ""}`,
    () => `<h3>3 · Label</h3>${r.error ? `<p class="pill bad">The AI did not load: ${esc(r.error)}</p><p class="small">Nothing was labelled. Try the small AI, or check your internet.</p>` : LAB.step < 3 ? `<p id="lab-progress" class="muted">Loading the AI and labelling…</p>` : `<p>${tagged.length} of ${r.kept.length} comments labelled by <code>${esc(tagged[0]?.model_version || "")}</code>${r.kept.some((x) => x.error) ? `, ${r.kept.filter((x) => x.error).length} failed` : ""}.</p>${tagged.slice(0, 5).map((x) => evCard(x)).join("")}`}`,
    () => `<h3>4 · Check</h3><p>${tagged.filter((x) => x.quote_verified).length} of ${tagged.length} quotes found word for word in the comment. Code fixed or marked ${tagged.filter((x) => x.problems?.length).length} AI answers.</p>${table(["Comment", "Problem"], tagged.filter((x) => x.problems?.length).slice(0, 20).map((x) => [x.evidence_id, esc(x.problems.join("; "))]))}`,
    () => `<h3>5 · Topics</h3><p>Topics in your ${tagged.length} comments${w ? " (with star fix)" : ""}:</p>${bars(sorted(wc(themesOf)).map(([k, v]) => [k, v, tl(k), VCOL[VAL(k)]]), { denom: tagged.length })}`,
    () => { const any = wc(themesOf); const opp = D.opportunities.items.filter((o) => !o.rejected).map((o) => [o.id + " " + o.hypothesis.slice(0, 70) + "…", any[o.theme] || 0]).filter(([, v]) => v).sort((a, b) => b[1] - a[1]); return `<h3>6 · Ideas</h3><p>How many of your comments back each idea:</p>${opp.length ? bars(opp.map(([k, v]) => [k, v, k]), { denom: tagged.length }) : "<p class='muted'>None of the ideas' topics appear.</p>"}`; },
    () => `<h3>7 · Next</h3><p>No person has checked these labels. Check a few yourself. Booked again? ${esc(sorted(wc((x) => x.repeat_status)).map(([k, v]) => `${human(k)} ${fmt(v)}`).join(", "))}.</p><div class="row"><button data-act="lab-csv">Download (CSV)</button><button data-act="lab-json">JSON</button></div>`,
  ];
  const last = LAB.step >= 3 ? 6 : LAB.step;
  LAB.view = Math.max(0, Math.min(LAB.view, last));
  out.innerHTML = `<div class="stepper">${LSTEPS.map((s, i) => `<span class="${i === LAB.view ? "on" : i <= last ? "done" : ""}">${i + 1} ${s}</span>`).join("")}</div>
    <div class="card">${panels[LAB.view]()}<div class="row" style="margin-top:16px;justify-content:space-between"><button data-act="lab-back" ${LAB.view === 0 ? "disabled" : ""}>← Back</button><button class="primary" data-act="lab-next" ${LAB.view >= last ? "disabled" : ""}>Next →</button></div></div>`;
}



// ======================================================= render + events
// Views: 5 main tabs, each with a few sub-tabs. One view at a time, so people switch instead of scrolling.
const TABS = [
  ["home", "Summary", "c1", [["home", "Summary", ["top", "dash"]]]],
  ["ask", "Ask the Desk", "c5", [["desk", "Research assistant", ["desk"]], ["lab", "Analyse your data", ["lab"]]]],
  ["found", "Insights", "c2", [["findings", "Key insights", ["findings"]], ["questions", "Research questions", ["questions"]], ["journey", "Customer journey", ["journey"]], ["segments", "Segments", ["segments"]]]],
  ["ideas", "Opportunities", "c4", [["opportunities", "Opportunities", ["opportunities"]]]],
  ["how", "Methodology", "c3", [["method", "Pipeline", ["method"]], ["sources", "Data sources", ["sources"]], ["validation", "AI evidence log", ["validation"]], ["caveats", "Bias and limits", ["caveats"]]]],
];
const SUBS = TABS.flatMap(([main, , col, subs]) => subs.map(([id, label, secs]) => ({ main, id, label, secs, col })));
const ORDER = [...SUBS.flatMap((x) => x.secs)];
const ALIAS = { overview: "home", summary: "home", top: "home", dash: "home", bias: "caveats", limits: "caveats", ask: "desk", found: "findings", ideas: "opportunities", how: "method" };
const subOf = (id) => SUBS.find((x) => x.id === id || x.secs.includes(id));
function render(only) {
  const page = $("#page");
  if (!only) {
    page.innerHTML = TABS.map(([main, , col, subs]) => `<div class="view ${col}" data-view="${main}" role="tabpanel" hidden>
      ${subs.length > 1 ? `<div class="subtabs wrap" role="tablist" aria-label="Sub-sections">${subs.map(([id, label]) => `<a href="#${id}" data-sub="${id}" role="tab">${label}</a>`).join("")}</div>` : ""}
      ${subs.map(([id, , secs]) => `<div class="subview" data-subview="${id}" hidden>${secs.map((k) => `<div data-sec="${k}">${safe(k)}</div>`).join("")}</div>`).join("")}</div>`).join("");
    $("#nav").innerHTML = TABS.map(([main, label, col, subs]) => `<li><a href="#${subs[0][0]}" class="${col}" data-tab="${main}" role="tab">${label}</a></li>`).join("");
    showTab(); return;
  }
  for (const k of [].concat(only)) { const el = page.querySelector(`[data-sec="${k}"]`); if (el) el.innerHTML = safe(k); }
}
function showTab(scroll = false) {
  const h0 = decodeURIComponent(location.hash.slice(1)) || "home", h = ALIAS[h0] || h0;
  let sub = subOf(h);
  if (!sub) { const el = document.getElementById(h); sub = el ? subOf(el.closest("[data-subview]")?.dataset.subview) : null; }
  sub = sub || SUBS[0];
  if (["bias", "limits"].includes(h0) && S.cav !== h0) { S.cav = h0; render("caveats"); }
  document.querySelectorAll("[data-view]").forEach((v) => (v.hidden = v.dataset.view !== sub.main));
  document.querySelectorAll("[data-subview]").forEach((v) => (v.hidden = v.dataset.subview !== sub.id));
  document.querySelectorAll("[data-sub]").forEach((a) => { const on = a.dataset.sub === sub.id; a.classList.toggle("active", on); a.setAttribute("aria-selected", on); });
  document.querySelectorAll("#nav a").forEach((a) => { const on = a.dataset.tab === sub.main; a.classList.toggle("active", on); a.setAttribute("aria-selected", on); a.setAttribute("href", "#" + (on ? sub.id : TABS.find((t) => t[0] === a.dataset.tab)[3][0][0])); });
  const target = document.getElementById(h), deep = target && !SUBS.some((x) => x.id === h) && !sub.secs.includes(h) && !TABS.some((t) => t[0] === h);
  setTimeout(() => (deep ? target.scrollIntoView() : window.scrollTo(0, 0)), 0);
}
window.addEventListener("hashchange", () => showTab(true));
function safe(k) { try { return SEC[k](); } catch (e) { console.error(e); return `<div class="wrap"><p class="pill bad">The ${k} section failed to render: ${esc(e.message)}</p></div>`; } }
const DATA_SECS = ["top", "dash", "findings", "questions", "journey", "segments", "opportunities", "caveats"];
const EV_COLS = ["evidence_id", "source_id", "platform", "source_url", "published_at", "rating", "text_kind", "raw_text", "core", "category", "city_display", "city_source", "journey_stage", "sentiment", "repeat_status", "primary_theme", "secondary_themes", "emergent_theme", "contradicts_themes", "need_trigger", "alternatives", "barriers", "unmet_needs", "expectations", "supporting_quote", "quote_verified", "interpretation", "evidence_type", "confidence", "needs_review", "model_version", "prompt_version", "validation_status"];
function slide() {
  oppState(); const s = D.stats, g = goldenSummary();
  const top = D.opportunities.items.filter((o) => !o.rejected).map((o) => ({ ...o, ws: weightedScore(R[o.id], W) })).sort((a, b) => (b.ws.score ?? -1) - (a.ws.score ?? -1) || b.n_support - a.n_support).slice(0, 3);
  return `# UC Discovery Engine\n\n**Inputs:** ${s.n_items} public feedback items kept from ${Object.keys(s.by_platform).length} platforms; ${s.n_labelled} AI-labelled (first set + seeded stratified sample of new store reviews), ${s.n_core} in the core set, plus a ${D.survey?.n_responses}-person survey and ${D.business_context?.items?.length ?? 0} business-context sources kept separate.\n\n**AI + checks:** schema-bound AI tagging (prompt classify-v1.0) → taxonomy and explicit-only checks → word-for-word quote verification (${s.n_quote_verified}/${s.n_core}) → deterministic counts and evidence-strength scoring. "Ask the Desk" answers questions from the same data with source tags and confidence.\n\n**Top opportunities (hypotheses, not measured uplift):**\n${top.map((o) => `- ${o.id}: ${o.hypothesis} (${o.n_support}/${o.n_eligible} items, ${Object.keys(o.source_diversity).length} sources, ${o.counter_ids.length} counter, strength ${o.ratings.evidence_strength}/5)`).join("\n")}\n\n**Validation:** ${g ? `${g.headline} human–AI agreement on ${g.m.n} blind golden-set items` : "golden set awaiting blind human labels"}.\n\n**Limits:** ${pct(s.sentiment.negative, s.n_core)}% negative, silent leavers absent, ${s.by_text_kind.paraphrase || 0} paraphrased items. Public feedback cannot estimate the 90-day rate.\n\n**Engine:** https://gangulapallavi.github.io/UC-Discovery-Engine-NL/\n`;
}
document.addEventListener("submit", (e) => { if (e.target.dataset.form === "desk") { e.preventDefault(); const i = $("#desk-q"); deskAsk(i.value); i.value = ""; } });
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const a = b.dataset.act, v = b.dataset.v;
  if (a === "only-dis") { S.onlyDis = b.checked; render("validation"); return; }
  const A = {
    scope: () => { S.scope = v; render(DATA_SECS); }, bias: () => { S.bias = v; render(DATA_SECS); },
    mix: () => { const t = prompt("Star mix for 1★,2★,3★,4★,5★ (percentages or counts, comma separated), e.g. from the app-store listing:", S.mix?.join(",") || ""); if (!t) return; const m = t.split(/[,\s]+/).map(Number); if (m.length === 5 && m.every((x) => x >= 0) && m.some((x) => x > 0)) { S.mix = m; localStorage.setItem("ucde-mix", JSON.stringify(m)); S.bias = "adjusted"; render(DATA_SECS); } },
    pipe: () => { S.pipe = +b.dataset.i; render("method"); },
    sview: () => { S.sview = v; render("sources"); },
    vview: () => { S.vview = v; render("validation"); },
    cav: () => { S.cav = v; render("caveats"); },
    stage: () => { S.stage = v; render("journey"); },
    "theme-quotes": () => quotesDrawer(`${tl(b.dataset.key)} · ${STAGES.find((s) => s[0] === S.stage)[1]}`, pool().filter((r) => r.journey_stage === S.stage && themesOf(r).includes(b.dataset.key))),
    seg: () => { S.seg = v; render("segments"); },
    oppview: () => { S.oppView = v; render("opportunities"); },
    "opp-quotes": () => { const o = D.opportunities.items.find((x) => x.id === b.dataset.id); quotesDrawer(`${o.id} · ${b.dataset.k === "counter_ids" ? "counter-evidence" : "supporting evidence"}`, o[b.dataset.k].map((id) => D.byId[id]).filter(Boolean), o.hypothesis); },
    "unmet-quotes": () => quotesDrawer(b.dataset.key, (unmetGroups(pool())[b.dataset.key] || []).map((id) => D.byId[id])),
    "reset-w": () => { W = { ...D.opportunities.weights }; saveOpp(); S.wOpen = true; render("opportunities"); },
    "close-drawer": closeDrawer,
    "desk-ask": () => deskAsk(b.dataset.q),
    dview: () => { S.dview = v; render("dash"); },
    "iv-quotes": () => openDrawer("Interview quotes", ivQuotesHTML()),
    "desk-go": () => { location.hash = "#desk"; deskAsk(b.dataset.q); },
    chip: () => { const art = b.closest("[id^=ans-]"); const ans = art ? DESK.answers[+art.id.slice(4)] : null; if (ans?.chips[b.dataset.id]) openDrawer(`${b.dataset.id} · ${ans.chips[b.dataset.id].title}`, Desk.chipHTML(ans, b.dataset.id)); },
    "desk-copy": async () => { try { await navigator.clipboard.writeText(Desk.plainText(DESK.answers[+b.dataset.i])); b.textContent = "✓ Copied"; } catch { b.textContent = "Copy failed"; } },
    "desk-sources": () => openDrawer("Sources for this answer", Desk.sourcesHTML(DESK.answers[+b.dataset.i])),
    freeze: () => { const g = gload(); g.frozen = true; g.frozen_at = new Date().toISOString(); gsave(g); render(["validation", "top", "dash"]); },
    "g-reset": () => { if (!gload().frozen) { localStorage.removeItem(GK); render("validation"); } },
    "g-template": () => download("golden_set_labelling.csv", toCSV(D.golden_set.items.map((g) => ({ ...g, human_repeat_status: "", human_primary_theme: "", human_secondary_themes: "", human_sentiment: "", human_alternatives: "" })), ["item_id", "evidence_id", "source_url", "text", "human_repeat_status", "human_primary_theme", "human_secondary_themes", "human_sentiment", "human_alternatives"]), "text/csv"),
    "g-json1": () => { const g = JSON.parse(localStorage.getItem(GK1) || "null"); if (!g?.labels) return; download("golden_round1_labels.json", JSON.stringify({ round: 1, labeller_role: "researcher", frozen_at: g.frozen_at, labels: g.labels }, null, 1), "application/json"); },
    "g-json": () => { const g = gload(); download("golden_human_labels.json", JSON.stringify({ labeller_role: "researcher", frozen_at: g.frozen_at, taxonomy_version: D.golden_set.taxonomy_version, labels: g.labels }, null, 1), "application/json"); },
    "g-csv": () => { const l = goldenLabels(); if (!l) return; download("golden_set_comparison.csv", toCSV(gRows(l).map(({ g, h, a }) => ({ item_id: g.item_id, evidence_id: g.evidence_id, source_url: g.source_url, text_excerpt: g.text.slice(0, 300), human_repeat_status: h.repeat_status, human_primary_theme: h.primary_theme, human_secondary_themes: h.secondary_themes, human_sentiment: h.sentiment, human_alternatives: h.alternatives, AI_repeat_status: a.repeat_status, AI_primary_theme: a.primary_theme, AI_secondary_themes: a.secondary_themes, AI_sentiment: a.sentiment, AI_alternatives: a.alternatives, AI_evidence_quote: a.supporting_quote, exact_match: ["repeat_status", "primary_theme", "sentiment"].every((f) => h[f] === a[f]), disagreement_type: ["repeat_status", "primary_theme", "sentiment"].filter((f) => h[f] !== a[f]).join("; ") })), ["item_id", "evidence_id", "source_url", "text_excerpt", "human_repeat_status", "human_primary_theme", "human_secondary_themes", "human_sentiment", "human_alternatives", "AI_repeat_status", "AI_primary_theme", "AI_secondary_themes", "AI_sentiment", "AI_alternatives", "AI_evidence_quote", "exact_match", "disagreement_type"]), "text/csv"); },
    "lab-run": labRun, "lab-back": () => { LAB.view--; renderLab(); }, "lab-next": () => { LAB.view++; renderLab(); },
    "lab-csv": () => download("live_results.csv", toCSV(LAB.results.kept, EV_COLS), "text/csv"), "lab-json": () => download("live_results.json", JSON.stringify(LAB.results.kept, null, 1), "application/json"),
    "x-ev": () => download("uc_evidence.csv", toCSV(D.evidence, EV_COLS), "text/csv"), "x-evj": () => download("uc_evidence.json", JSON.stringify(D.evidence, null, 1), "application/json"),
    "x-opp": () => { oppState(); download("uc_opportunities.csv", toCSV(D.opportunities.items.map((o) => ({ ...o, ...Object.fromEntries(Object.entries(R[o.id]).map(([k, x]) => ["rating_" + k, x])), weighted_score: o.rejected ? null : weightedScore(R[o.id], W).score, n_counter: o.counter_ids.length, sources: Object.keys(o.source_diversity).length })), ["id", "hypothesis", "journey_stage", "theme", "n_support", "n_eligible", "n_counter", "sources", "rating_evidence_strength", "rating_retention_relevance", "rating_customer_value", "rating_customer_control", "rating_feasibility", "weighted_score", "retention_mechanism", "rejected", "constraint_note", "supporting_ids", "counter_ids"]), "text/csv"); },
    "x-stats": () => download("uc_stats.json", JSON.stringify(D.stats, null, 1), "application/json"), "x-slide": () => download("uc_engine_slide.md", slide(), "text/markdown"),
    "retry-embed": () => AI.loadEmbedder().catch(() => {}), "retry-nli": () => AI.loadNLI().catch(() => {}), "retry-llm": () => AI.loadLLM(AI.aiState.llmId || AI.MODELS.llmOptions[0].id).catch(() => {}), "hide-toast": () => $("#ai-status").classList.remove("show"),
  };
  if (A[a]) { if (b.tagName !== "INPUT") e.preventDefault(); await A[a](); }
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.w) { oppState(); W[t.dataset.w] = +t.value; saveOpp(); t.nextElementSibling.textContent = Math.round(W[t.dataset.w] * 100) + "%"; clearTimeout(t._t); t._t = setTimeout(() => { S.wOpen = true; render("opportunities"); $(`#w-${t.dataset.w}`)?.focus(); }, 300); }
  if (t.classList.contains("mixin")) LAB.mix[+t.dataset.i] = Math.max(0, +t.value || 0);
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.rate) { oppState(); R[t.dataset.rate][t.dataset.dim] = t.value ? +t.value : null; saveOpp(); render("opportunities"); }
  if (t.dataset.map) LAB.map[t.dataset.map] = t.value;
  if (t.dataset.g) {
    const g = gload(); if (g.frozen) return; const id = t.closest("[data-item]").dataset.item; g.labels[id] = g.labels[id] || {};
    g.labels[id][t.dataset.g] = t.type === "checkbox" ? [...t.closest("[data-item]").querySelectorAll(`input[data-g="${t.dataset.g}"]:checked`)].map((x) => x.value) : t.value; gsave(g);
    const done = Object.values(g.labels).filter((l) => l.repeat_status && l.primary_theme && l.sentiment).length; const nG = D.golden_set.items.length, f = $('[data-act="freeze"]'); if (f) f.disabled = done < nG; const gl = $("#g-left"); if (gl) gl.innerHTML = gLeft(done, nG);
    const l = g.labels[id], box = t.closest("[data-item]"), ok = l.repeat_status && l.primary_theme && l.sentiment; box.classList.toggle("todo", !ok);
  }
  if (t.id === "file" && t.files[0]) handleFile(t.files[0]);
});
async function handleFile(f) { try { const rows = await readFile(f); if (!rows.length) throw new Error("no rows found"); labLoad(rows); } catch (err) { $("#lab-map").innerHTML = `<p class="pill bad">Could not read the file: ${esc(err.message)}</p>`; } }
document.addEventListener("dragover", (e) => { const d = e.target.closest?.("#drop"); if (d) { e.preventDefault(); d.classList.add("over"); } });
document.addEventListener("dragleave", (e) => e.target.closest?.("#drop")?.classList.remove("over"));
document.addEventListener("drop", (e) => { const d = e.target.closest?.("#drop"); if (d) { e.preventDefault(); d.classList.remove("over"); if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); } });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
loadData().then(() => {
  Desk.initDesk({ D, pool, tl, human, cap, sorted, evCard, bars, table, pct, unmetGroups, golden: goldenSummary, openDrawer, scopeLabel: () => (S.scope === "core" ? "main services" : "all reviews"), interviews: () => (D.interviews?.items?.length ? D.interviews : null) });
  render(); if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}).catch((e) => { $("#page").innerHTML = `<div class="wrap" style="padding:80px 0"><p class="pill bad">Could not load the evidence base: ${esc(e.message)}</p><p>If you opened index.html from disk, serve the folder instead (see README).</p></div>`; });
