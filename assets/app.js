import { esc, toCSV, themesOf, agreement, microF1, wilson, pct, weightedScore } from "./core.js";
import * as AI from "./ai.js";
import * as Desk from "./desk.js";

// =============================================================== data
const D = {};
const FILES = ["taxonomy", "evidence", "stats", "opportunities", "survey", "run_log", "cleaning_stats", "corrections", "golden_set", "business_context", "golden_human_labels", "interviews"];
async function loadData() {
  await Promise.all(FILES.map(async (f) => { try { D[f] = await fetch(`data/${f}.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)); } catch { D[f] = null; } }));
  if (!D.golden_human_labels?.labels) D.golden_human_labels = null;
  D.byId = Object.fromEntries(D.evidence.map((r) => [r.evidence_id, r]));
  D.themeLabel = Object.fromEntries(D.taxonomy.themes.map((t) => [t.id, t.label]));
  D.session = [];
}
const REPO = "https://github.com/gangulapallavi/UC-Discovery-Engine-NL";
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const tl = (id) => (id?.startsWith("emergent:") ? cap(id.slice(9).replace(/_/g, " ")) : D.themeLabel[id] || id);
const human = (s) => String(s ?? "unknown").replace(/_/g, " ");
const sorted = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]);
const RET_POS = ["completed_repeat", "intent_to_return"], RET_NEG = ["explicit_non_repeat", "intent_not_to_return"];
const $ = (s, el = document) => el.querySelector(s);
const sq = (re) => D.survey?.questions.find((q) => re.test(q.question));

// ----------------------------------------------------- global view state
const S = { scope: "core", bias: "collected", mix: JSON.parse(localStorage.getItem("ucde-mix") || "null"), stage: "service_delivery", seg: "return", oppView: "rank", pipe: 0, onlyDis: false };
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
const VLAB = { problem: "Problem", praise: "Praise", neutral: "Need or behaviour" };

// ======================================================= UI helpers
function strength(n) { return `<span class="strength" aria-label="evidence strength ${n} of 5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</span>`; }
function table(cols, rows) { return `<div class="tablewrap"><table><thead><tr>${cols.map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`; }
function bars(entries, { denom, act, unit = "items", color } = {}) {
  const m = Math.max(1e-9, ...entries.map((e) => e[1]));
  return `<div class="bars">${entries.map(([k, v, label, col]) => {
    const tip = `${label || k}: ${fmt(v)} ${unit}${denom ? ` of ${fmt(denom)} (${pct(v, denom)}%)` : ""}`;
    const inner = `<span>${esc(label || k)}</span><span class="track"><span class="fill" style="width:${(100 * v) / m}%;background:${col || color || "var(--neutral)"}"></span></span><span class="val">${fmt(v)}${denom ? ` · ${pct(v, denom)}%` : ""}</span>`;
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
    <div class="meta">${r.evidence_id} · ${esc(human(r.platform))} · ${esc(r.published_at || "undated")}${r.rating ? ` · ${r.rating}★` : ""}${r.city_display && r.city_display !== "unknown" ? ` · ${esc(r.city_display)}` : ""}${r.source_url ? ` · <a href="${esc(r.source_url)}" target="_blank" rel="noopener noreferrer">source</a>` : ""}${para ? ` · <span title="The researcher's paraphrase of a public post, not the customer's own words">paraphrase</span>` : ""}${r.live ? ` · <span class="pill ai">live</span>` : ""}</div>
    <p class="quote ${para ? "para" : ""}">${highlight(r.raw_text, r.quote_verified ? r.supporting_quote : "")}</p>
    ${labels && r.ai_labelled ? `<div><span class="pill ai">${esc(tl(r.primary_theme))}</span>${(r.secondary_themes || []).map((t) => `<span class="pill">${esc(tl(t))}</span>`).join("")}${r.emergent_theme ? `<span class="pill ai">new: ${esc(human(r.emergent_theme))}</span>` : ""}<span class="pill">${esc(human(r.repeat_status))}</span>${(r.alternatives || []).map((a) => `<span class="pill">went to: ${esc(human(a))}</span>`).join("")}${(r.contradicts_themes || []).map((a) => `<span class="pill bad">counter to: ${esc(tl(a))}</span>`).join("")}${r.validation_status === "corrected" ? `<span class="pill good">human-corrected</span>` : ""}</div>
    <p class="tiny faint" style="margin:4px 0 0">AI reading: ${esc(r.interpretation || "")} (${esc(r.evidence_type)}, ${esc(r.confidence)} confidence)</p>` : ""}</article>`;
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
  return `<section class="hero" id="top"><div class="wrap">
    <p class="eyebrow">Urban Company · Consumer Growth · Part 1 discovery</p>
    <h1>Why do customers book again, and why don't they?</h1>
    <p class="lede">An AI research engine that reads public feedback on Urban Company and the researcher's own survey, tags what people <em>do</em> (not just how they feel), checks every quote against its source and compares opportunities that could lift the share of customers who book again within 90 days.</p>
    <div class="controls"><span class="small muted">Reviews in view</span>
      <div class="seg" role="group" aria-label="Scope"><button data-act="scope" data-v="core" aria-pressed="${S.scope === "core"}">Core categories</button><button data-act="scope" data-v="all" aria-pressed="${S.scope === "all"}">All reviews</button></div>
      <span class="tiny faint">Core = India, excluding InstaHelp and Native products</span></div>
    <p class="small faint" style="margin-top:14px">The metric: of customers whose first completed booking in a month is in a core category (InstaHelp excluded), the share who complete another booking in any category within 90 days. Redos, warranty and refunded bookings do not count. Public feedback cannot measure this rate. It shows the reasons behind it.</p>
  </div></section>`;
};

// ---------------- Ask the Desk (right after the overview)
const DESK_SUGGEST = ["Why do people not book the second time?", "Why do satisfied customers not come back?", "Who do customers call instead of Urban Company?", "What triggers the next home-service need?", "How do AC repair and cleaning differ?", "What happens to the relationship with the professional?", "Which opportunities have the strongest evidence?", "How reliable is this data?"];
const DESK = { answers: [], extra: {} };
SEC.desk = () => `<section class="block desk-block" id="desk"><div class="wrap">
  <p class="eyebrow">Ask the Desk</p>
  <h2>Ask anything about the research</h2>
  <p class="lede">The Desk answers from the uploaded data only: ${D.stats.n_items} public feedback items and the ${D.survey?.n_responses}-person survey. Every number is computed in your browser, every claim has a source tag you can open, and each answer states its confidence.</p>
  <div class="desk">
    <div id="desk-thread" class="desk-thread" aria-live="polite">${DESK.answers.length ? DESK.answers.map((a, i) => Desk.renderAnswer(a, i, DESK.extra[i])).join("") : `<div class="desk-empty"><p class="muted small">Try one of these, or type your own question.</p></div>`}</div>
    <div class="row desk-suggest">${DESK_SUGGEST.map((d) => `<button class="small" data-act="desk-ask" data-q="${esc(d)}">${esc(d)}</button>`).join("")}</div>
    <form class="desk-input" data-form="desk"><label for="desk-q" class="sr">Your question</label><input id="desk-q" autocomplete="off" placeholder="Ask the Desk, e.g. why do people switch to a local technician?" maxlength="300"><button class="primary" type="submit">Ask</button></form>
    <div class="row tiny faint" style="margin-top:8px"><label><input type="checkbox" id="desk-llm" ${AI.hasWebGPU() ? "" : "disabled"}> Also write the answer with an in-browser AI model ${AI.hasWebGPU() ? "(about 1 GB, one-time download)" : "(needs desktop Chrome or Edge)"}</label></div>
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
const PLATFORM_NAMES = { uc_company_hosted: "Urban Company website", trustpilot: "Trustpilot", reddit: "Reddit", complaint_forum: "Complaint forums", mouthshut: "MouthShut", justdial: "Justdial", app_store: "App Store", google_play: "Google Play", social: "Social media" };
function stack(parts, total) {
  return `<div class="stack" role="img" aria-label="${esc(parts.map(([l, v]) => `${l} ${v}`).join(", "))}">${parts.filter(([, v]) => v).map(([l, v, c]) => `<span style="flex:${v};background:${c}" title="${esc(l)}: ${v} of ${total}">${pct(v, total) >= 9 ? v : ""}</span>`).join("")}</div>
  <div class="legend">${parts.map(([l, v, c]) => `<span><i style="background:${c}"></i>${esc(l)} <b>${v}</b></span>`).join("")}</div>`;
}
SEC.dash = () => {
  const c = pool(), n = c.length, sent = wcount(c, (r) => r.sentiment), sTot = Object.values(sent).reduce((a, b) => a + b, 0);
  const ret = sq(/another Urban Company booking within the following 90/i)?.counts || {}, rN = Object.values(ret).reduce((a, b) => a + b, 0);
  const yes = (ret["Yes — a different core service category"] || 0) + (ret["Yes — same service category"] || 0);
  const who = sq(/who actually did the work/i), any = wcount(c, themesOf);
  const imp = sq(/which ONE improvement/i);
  const opps = D.opportunities.items.filter((o) => !o.rejected).sort((a, b) => (b.ratings.evidence_strength || 0) - (a.ratings.evidence_strength || 0) || b.n_support - a.n_support).slice(0, 3);
  const g = goldenSummary(), rs = wcount(c, (r) => RS_GROUP(r.repeat_status));
  const open = (tab, label) => `<a class="open" href="#${tab}">${label} →</a>`;
  return `<section class="block dash" id="dash"><div class="wrap">
    <p class="eyebrow">Dashboard</p>
    <h2>Everything at a glance</h2>
    <p class="lede">Real counts from the ${n} public items in view and the ${D.survey?.n_responses ?? 0}-person survey. Click any panel's link to open the full view.</p>
    <div class="kpis">
      <a class="kpi k1" href="#questions"><b>${n}</b><span>public feedback items</span></a>
      <a class="kpi k2" href="#segments"><b>${D.survey?.n_responses ?? 0}</b><span>survey responses</span></a>
      <a class="kpi k3" href="#segments"><b>${yes}/${rN - (ret["The full 90 days have not passed yet"] || 0)}</b><span>surveyed customers with a full 90 days who booked again</span></a>
      <a class="kpi k4" href="#bias"><b>${pct(sent.negative || 0, sTot)}%</b><span>of public items are negative</span></a>
      <a class="kpi k5" href="#validation"><b>${D.stats.n_quote_verified}/${D.stats.n_core}</b><span>AI quotes found word for word</span></a>
      <a class="kpi k6" href="#validation"><b>${g ? g.headline : "Pending"}</b><span>${g ? "AI agrees with a human" : "AI vs human test: waiting for your labels"}</span></a>
    </div>
    <div class="dgrid">
      <div class="panel"><h3>Did surveyed customers book again within 90 days?</h3>
        ${stack([["Yes, different category", ret["Yes — a different core service category"] || 0, "var(--praise)"], ["Yes, same category", ret["Yes — same service category"] || 0, "color-mix(in srgb,var(--praise) 55%,var(--paper))"], ["No", ret["No"] || 0, "var(--problem)"], ["90 days not over", ret["The full 90 days have not passed yet"] || 0, "var(--ink-3)"], ["Not sure", ret["I’m not sure / can’t remember"] || 0, "var(--rule)"]], rN)}
        <p class="tiny faint">Self-reported, n=${rN}. Not a measured repeat rate.</p>${open("segments", "Who's different")}</div>
      <div class="panel"><h3>Who did the next job?</h3>
        ${who ? bars(sorted(who.counts).filter(([k]) => !/Not applicable/.test(k)).slice(0, 5).map(([k, v]) => [k, v, k, k === "Urban Company" ? "var(--praise)" : /local/i.test(k) ? "var(--problem)" : "var(--neutral)"]), { denom: who.n_answered, unit: "people" }) : ""}
        ${open("journey", "Journey")}</div>
      <div class="panel"><h3>What public feedback talks about most</h3>
        ${bars(sorted(any).slice(0, 6).map(([k, v]) => [k, v, tl(k), VCOL[VAL(k)]]), { denom: n })}
        <div class="legend">${Object.entries(VLAB).map(([k, l]) => `<span><i style="background:${VCOL[k]}"></i>${l}</span>`).join("")}</div>${open("journey", "Journey")}</div>
      <div class="panel"><h3>Tone and repeat signals in public posts</h3>
        <p class="small muted" style="margin:0 0 4px">Tone</p>
        ${stack([["Negative", Math.round(sent.negative || 0), "var(--problem)"], ["Mixed or neutral", Math.round((sent.mixed || 0) + (sent.neutral || 0) + (sent.unknown || 0)), "var(--s4)"], ["Positive", Math.round(sent.positive || 0), "var(--praise)"]], Math.round(sTot))}
        <p class="small muted" style="margin:14px 0 4px">Does the writer say they booked again?</p>
        ${stack([["Came back", Math.round(rs["Came back"] || 0), "var(--praise)"], ["Stopped", Math.round(rs["Stopped"] || 0), "var(--problem)"], ["Can't tell", Math.round(rs["Can't tell"] || 0), "var(--rule)"]], n)}
        <p class="tiny faint">Most posts don't say, which is why the survey matters.</p>${open("bias", "Bias")}</div>
      <div class="panel"><h3>What customers say would help</h3>
        ${imp ? bars(sorted(imp.counts).filter(([k]) => !/^Other$/.test(k)).slice(0, 5).map(([k, v]) => [k, v, k, /None/.test(k) ? "var(--ink-3)" : "var(--s5)"]), { denom: imp.n_answered, unit: "people" }) : ""}
        <p class="tiny faint">Survey; prices and discounts were excluded from the options.</p>${open("opportunities", "Opportunities")}</div>
      <div class="panel"><h3>Strongest-evidence opportunities</h3>
        <ol class="olist">${opps.map((o) => `<li><span class="oid">${esc(o.id)}</span> ${esc(o.hypothesis)} <span class="tiny faint">${o.n_support} items · strength ${o.ratings.evidence_strength}/5</span></li>`).join("")}</ol>
        ${open("opportunities", "All opportunities")}</div>
      <div class="panel"><h3>Where the feedback comes from</h3>
        ${bars(sorted(c.reduce((m, r) => ((m[r.platform] = (m[r.platform] || 0) + 1), m), {})).slice(0, 6).map(([k, v], i) => [k, v, PLATFORM_NAMES[k] || cap(human(k)), ["var(--s5)", "var(--neutral)", "var(--praise)", "var(--s4)", "var(--problem)", "var(--ink-3)"][i]]), { denom: n })}
        ${open("method", "How it works")}</div>
      <div class="panel ask"><h3>Have a question?</h3><p class="small">Ask the Desk answers from this data with source tags and a confidence level.</p>
        <div class="row" style="gap:6px">${DESK_SUGGEST.slice(0, 3).map((d) => `<button class="small chipq" data-act="desk-go" data-q="${esc(d)}">${esc(d)}</button>`).join("")}</div>${open("desk", "Open Ask the Desk")}</div>
    </div>
  </div></section>`;
};

// ---------------- Interviews: a ready slot for real, consented interviews
const IV_RET = { yes_same: ["Came back, same category", "var(--praise)"], yes_different: ["Came back, other category", "color-mix(in srgb,var(--praise) 60%,var(--paper))"], yes: ["Came back", "var(--praise)"], no: ["Did not come back", "var(--problem)"], not_yet: ["90 days not over", "var(--ink-3)"], unsure: ["Not sure", "var(--rule)"] };
SEC.interviews = () => {
  const iv = D.interviews || { items: [] }, items = iv.items || [];
  const head = `<p class="eyebrow">Interviews</p><h2>What customers say in their own words</h2>`;
  if (!items.length) return `<section class="block" id="interviews"><div class="wrap">${head}
    <p class="lede">No interviews have been added yet. This space fills in automatically once real, consented interviews are imported. Nothing here is simulated, and the rest of the engine doesn't depend on it.</p>
    <div class="grid g3">
      <div class="card"><p class="eyebrow">Step 1</p><h3>Talk to 5 or 6 real customers</h3><p class="small muted">People who booked a core service in the last six months: some who booked again within 90 days and some who didn't, across more than one category. Note their total bookings and whether the 90 days have passed.</p></div>
      <div class="card"><p class="eyebrow">Step 2</p><h3>Fill in the template</h3><p class="small muted">One row per quote, in the customer's exact words, with consent marked "yes". Keep your own interpretation in the note column. Don't write names.</p><p class="small"><a href="${REPO}/blob/main/templates/interviews_template.csv">Open the template (CSV)</a></p></div>
      <div class="card"><p class="eyebrow">Step 3</p><h3>Send it over</h3><p class="small muted">The import removes names, phone numbers and emails, rejects rows without consent or a real quote, and publishes the result here and in Ask the Desk.</p></div>
    </div>
    <div class="card" style="margin-top:16px"><h3>Questions to ask</h3><ol class="small">
      <li>Take me back to your last Urban Company booking. What prompted it?</li>
      <li>What did you expect once the professional had finished?</li>
      <li>The next time something at home needed doing, who did you call, and why?</li>
      <li>Did you keep anything from the visit, such as a number, receipt or name? Did you use it?</li>
      <li>Have you ever been unsure which service a problem needed? What did you do?</li>
      <li>If the service was fine, what could still make you hesitate next time?</li>
      <li>Would reminders about upcoming home care help? What would make them annoying?</li></ol>
      <p class="tiny faint">Ask about what happened, not what they would do. Separate quotes from your interpretation.</p></div>
  </div></section>`;
  const ids = [...new Set(items.map((r) => r.interview_id))], ret = iv.returned_90d || {}, nI = ids.length;
  return `<section class="block" id="interviews"><div class="wrap">${head}
    <p class="lede">${nI} real, consented interview${nI === 1 ? "" : "s"} and ${items.length} quote${items.length === 1 ? "" : "s"}, with names and contact details removed. Small samples show reasons, not rates.</p>
    <div class="dgrid">
      <div class="panel"><h3>Did they book again within 90 days?</h3>${stack(Object.entries(ret).map(([k, v]) => [IV_RET[k]?.[0] || k, v, IV_RET[k]?.[1] || "var(--neutral)"]), nI)}</div>
      <div class="panel"><h3>Themes raised</h3>${bars(sorted(iv.themes || {}).map(([k, v]) => [k, v, D.themeLabel[k] || cap(human(k)), "var(--s5)"]), { denom: nI, unit: "mentions" })}</div>
    </div>
    <h3 style="margin-top:28px">In their words</h3>
    <div class="grid g2">${items.map((r) => `<div class="card"><p class="meta tiny faint">${esc(r.interview_id)}${r.date ? " · " + esc(r.date) : ""} · ${esc(IV_RET[r.returned_90d]?.[0] || r.returned_90d)}${r.anchor_category ? " · " + esc(r.anchor_category) : ""}</p><p class="quote">“${esc(r.quote)}”</p>${r.researcher_note ? `<p class="small muted"><strong>Researcher note:</strong> ${esc(r.researcher_note)}</p>` : ""}${(r.themes || []).map((t) => `<span class="pill">${esc(D.themeLabel[t] || human(t))}</span>`).join("")}</div>`).join("")}</div>
  </div></section>`;
};

SEC.findings = () => {
  const c = pool(), w = weights(c);
  const sent = wcount(c, (r) => r.sentiment), neg = sent.negative || 0, tot = Object.values(sent).reduce((a, b) => a + b, 0);
  const noIssue = sq(/issues have you personally faced/i)?.counts?.["No issues faced"];
  const one = sq(/relationship with the professional/i), oneTime = one?.counts?.["They were a one-time provider; I did not keep their details"] ?? 0;
  const who = sq(/who actually did the work/i), local = who?.counts?.["A local person I already knew"] ?? 0, ucw = who?.counts?.["Urban Company"] ?? 0;
  const any = wcount(c, themesOf), top3 = sorted(any).filter(([k]) => VAL(k) === "problem").slice(0, 3);
  const canMix = !!targetMix();
  return `<section class="block" id="findings"><div class="wrap">
    <p class="eyebrow">Findings</p>
    <h2>Loud reviews exaggerate problems</h2>
    <p class="lede">${pct(neg, tot)}% of the public feedback in view is negative${w ? " after re-weighting" : ""}. Yet in the researcher's survey, ${noIssue ?? "?"} of ${D.survey?.n_responses ?? "?"} recent customers said they had faced no issues at all. Unhappy customers post more, and people who quietly stop booking post nothing. Read every public count as "what people complain about", not "how often it happens".</p>
    <div class="row" style="margin-bottom:8px">
      <div class="seg" role="group" aria-label="Bias view"><button data-act="bias" data-v="collected" aria-pressed="${S.bias === "collected"}">As collected</button><button data-act="bias" data-v="adjusted" aria-pressed="${S.bias === "adjusted"}" ${canMix ? "" : "disabled"}>Star-weighted</button></div>
      <span class="small muted">${D.stats.bias ? "Weights match the star mix of all Google Play ratings." : S.mix ? `Weights match your star mix: ${S.mix.join(" / ")} (1★ to 5★). <button class="link" data-act="mix">Change</button>` : `Star-weighting needs a reference star mix. It is filled in automatically once the Play Store collection runs. Until then you can <button class="link" data-act="mix">enter one</button>.`}</span>
    </div>
    ${w ? `<p class="tiny faint">Weights per star (1★ to 5★): ${w.map((x) => x.toFixed(2)).join(", ")}. Items without a star rating keep weight 1. Weighting corrects the star mix, not silent churn.</p>` : ""}
    <h3 style="margin-top:40px">Three things to know</h3>
    <div class="three" style="margin-top:14px">
      <div class="card"><h3>The relationship ends at "job done"</h3><p class="muted">${oneTime} of ${one?.n_answered ?? "?"} surveyed customers treated the professional as one-time and kept no details. For the most recent other job, ${local} used a local person they already knew and ${ucw} used Urban Company. Public reviews almost never describe this moment, which is why it is easy to miss.</p></div>
      <div class="card"><h3>Reliability failures drive the stated exits</h3><p class="muted">${top3.map(([k, v]) => `${esc(tl(k))} (${fmt(v)})`).join(", ")} lead the complaints. Explicit leavers usually describe one failed visit plus a poor recovery, then name where they went instead.</p></div>
      <div class="card"><h3>A risk nobody planned for: damage</h3><p class="muted">${fmt(any["emergent:property_damage"] || 0)} items describe damage to fittings, floors or appliances, mostly from bathroom cleaning. It was not in the starting hypotheses. The AI surfaced it, and it raises the felt risk of letting anyone in again.</p></div>
    </div>
  </div></section>`;
};

const PIPE = () => {
  const cs = D.cleaning_stats || {}, s = D.stats, excl = Object.values(cs.exclusion_reasons || {}).reduce((a, b) => a + b, 0);
  const raw = Object.values(cs.per_source || {}).reduce((a, v) => a + (v.raw_count || 0), 0);
  const probs = D.evidence.filter((r) => (r.label_problems || []).length).length;
  return [
    ["Collect", `${raw} rows`, "Gathers public posts from review sites, complaint forums, Reddit and app stores. Company letters and news go to a separate business-context pile.", `The researcher compiled the first ${raw} rows by hand from public pages. Collectors for Play Store, App Store and Reddit run as a GitHub Action. No logged-in pages are touched.`],
    ["Clean", `${excl} removed`, "Applies an 18-month window, drops items too short to mean anything, removes exact and near duplicates, and redacts phone numbers, emails, booking IDs and names.", `Every exclusion is logged with a reason (${esc(Object.entries(cs.exclusion_reasons || {}).map(([k, v]) => `${human(k)} ${v}`).join(", "))}). A person reviewed the redactions and fixed two rules (see Validation).`],
    ["Tag", `${s.n_labelled} labelled`, "A language model reads each item and fills a fixed schema: journey stage, repeat status, triggers, barriers, alternatives, unmet needs, themes and counter-evidence, with a supporting quote.", "The prompt forbids guessing: silence never means non-return, and city or household only count if written in the text."],
    ["Verify", `${s.n_quote_verified} quotes OK`, "Code checks every label against the taxonomy and confirms each supporting quote appears word for word in the source.", `${probs} AI outputs were corrected by code (for example a city that was not in the text). Unverifiable quotes would be flagged for review.`],
    ["Discover", `${Object.keys(s.emergent).length} new themes`, "Counts themes and lets new ones emerge beyond the starting hypotheses.", `The AI proposed ${Object.keys(s.emergent).map(human).join(", ")}. A person kept "property damage" and "diagnosis distrust" as opportunities.`],
    ["Compare", `${D.opportunities.items.filter((o) => !o.rejected).length} opportunities`, "Deterministic code counts supporting and contradicting items, source spread and explicitness, and scores evidence strength.", "A person rates retention relevance, customer value, control and feasibility. Pricing ideas are rejected by the case constraints."],
    ["Validate", D.golden_human_labels ? "done" : "20 items", "A blind human golden set measures how often the AI agrees with a person, field by field.", "The human labels first and freezes them, then the AI labels are revealed. Every upheld disagreement becomes a logged correction."],
  ];
};
SEC.method = () => {
  const p = PIPE(), cur = p[S.pipe];
  return `<section class="block" id="method"><div class="wrap">
    <p class="eyebrow">How it works</p>
    <h2>Seven steps from raw comments to ranked opportunities</h2>
    <p class="lede">Click a step to see what the AI did and what a person checked.</p>
    <div class="pipe" role="group" aria-label="Pipeline steps">${p.map((x, i) => `<button data-act="pipe" data-i="${i}" aria-pressed="${i === S.pipe}"><span class="n">0${i + 1}</span><span class="t">${x[0]}</span><span class="c">${x[1]}</span></button>`).join("")}</div>
    <div class="card pipe-detail"><div><h4>What the AI or code did</h4><p>${cur[2]}</p></div><div><h4>What a person checked</h4><p>${cur[3]}</p></div></div>
    <p class="small" style="margin-top:14px">Want to watch it work? <a href="#lab">Run the seven steps on your own reviews</a>.</p>
    <div class="grid g2" style="margin-top:44px">
      <div><h3>Items kept, by source</h3>${bars(sorted(D.stats.by_platform).map(([k, v]) => [k, v, cap(human(k))]), { denom: D.stats.n_items })}
        <p class="tiny faint">${D.stats.by_text_kind.paraphrase || 0} of ${D.stats.n_items} items are the researcher's paraphrases of public posts, not the customer's own words. They are marked as such everywhere.</p></div>
      <div><h3>Not yet in the data</h3>
        <p class="small muted">Google Play, App Store and Reddit collectors are built but have not run yet, because the build machine's network blocks those sites. They run from GitHub instead (Actions → Collect public feedback). YouTube and X need accounts or keys, so they are left out.</p>
        <h3 style="margin-top:22px">What the company and market say</h3>
        <p class="small muted">${D.business_context?.items?.length ?? 0} investor, news and aggregate sources are kept apart from customer feedback.</p>
        <details><summary class="small">See the business-context sources</summary><ul class="small">${(D.business_context?.items || []).map((b) => `<li>${esc(b.source_label)}: ${esc((b.text || "").slice(0, 140))}${b.url ? ` <a href="${esc(b.url)}" target="_blank" rel="noopener noreferrer">link</a>` : ""}</li>`).join("")}</ul></details>
        <p class="small"><a href="${REPO}/blob/main/docs/EVIDENCE_LOG.md">Full source register and evidence log →</a></p></div>
    </div>
  </div></section>`;
};

// ---------------- eight discovery questions
const UNMET = [["Reach a human when it goes wrong", /phone|human|reach/i], ["Confidence the fix will last", /last|warranty|assurance|working outcome|repair will/i], ["Know what I'm booking", /scope|combined|right service|option/i], ["Continuity with a known pro or history", /professional|cleaner|history|follow-up|knows my home/i], ["Check the work was done", /verify|completion/i]];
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
    { q: "What do customers expect after a booking is completed?", s: 3, a: "That the fix lasts, and that someone answers if it doesn't.", body: `<p>Of ${post.length} items about the period after a visit, most describe a fault returning or a follow-up that never came: an AC leaking again within a month, a washing machine fault back in 15 days with a 5-day warranty, a pest-control follow-up missed twice. Expectations are rarely stated when things go well. They surface when they are broken.</p>`, ids: ids(post.filter((r) => themesOf(r).some((t) => ["support_resolution", "trust_inconsistency", "no_continuity"].includes(t)))) },
    { q: "How do customers notice their next home-service need?", s: 1, a: "Mostly when something breaks, they move or a festival comes. Planned maintenance is barely mentioned in public.", body: `<p>Triggers named in public feedback: ${sorted(trig).map(([k, v]) => `${human(k)} ${fmt(v)}`).join(", ") || "none"}. That is very thin, because people rarely post about the moment a need appears. The survey shows needs do appear: within 90 days of the booking, ${(need?.counts?.["Yes, one other need"] || 0) + (need?.counts?.["Yes, two or more needs"] || 0)} of ${need?.n_answered} had at least one more need.</p>${svbars(need)}<p class="small muted">Evidence gap: a key interview question.</p>`, ids: ids(c.filter((r) => (r.need_trigger || []).length)) },
    { q: "Who do they turn to for the same or a different service?", s: 3, a: "Often a local person they already know. Urban Company wins the next job only about half the time in the survey.", body: `<p>Survey: for the most recent job other than the Urban Company booking, the work was done by:</p>${svbars(who)}<p>Public feedback names alternatives in ${alts.length} items: ${sorted(wcount(alts, (r) => r.alternatives)).map(([k, v]) => `${human(k)} ${fmt(v)}`).join(", ")}.</p>`, ids: ids(alts) },
    { q: "In their own words, why do they book again, or not?", s: 4, a: "They leave after a failed visit that isn't recovered. They stay when the result is reliable and they trust the team.", body: `<p>People who say they stopped or won't return (${leavers.length}) mostly cite ${top(leavers)}. People who returned or say they will (${stayers.length}) cite ${top(stayers)}.</p><p>Survey: when they chose a provider, the top reasons were ${sorted(choose?.counts || {}).slice(0, 3).map(([k, v]) => `"${k}" (${v})`).join(", ")}.</p>`, ids: ids([...leavers, ...stayers]) },
    { q: "What alternatives and workarounds do they use?", s: 2, a: "Local technicians, brand service centres, neighbours' picks, other apps, and sometimes the same professional, off the app.", body: `<p>One customer describes repair staff handing out a personal number "to book the next visit outside the app". Another says people in their building all use the same provider. Survey reasons for giving a job elsewhere:</p>${svbars(why)}`, ids: ids(alts.concat(c.filter((r) => r.emergent_theme === "pro_initiated_off_app"))) },
    { q: "What separates customers who return from those who don't?", s: 2, a: "Returners still complain, mostly about declining consistency. Leavers describe a single broken promise and a poor recovery.", body: `<p>Only ${leavers.length + stayers.length} of ${c.length} items say anything explicit about coming back, so treat this as direction, not proof. Repeat users mention routines such as regular bathroom cleaning or yearly AC service, which contradicts the idea that usage is only reactive.</p><p>Survey: next time a need came up:</p>${svbars(next)}`, ids: ids(stayers.concat(leavers), 8) },
    { q: "How do patterns differ by category, city, household and channel?", s: 2, a: "Cleaning is about damage and thoroughness. Repairs are about wrong diagnosis and faults that come back. Cities and households are too sparse to compare.", body: (() => { const cats = ["cleaning", "ac_appliance_repair", "salon_beauty_spa"].map((k) => [k, c.filter((r) => r.category === k)]); return `<p>${cats.map(([k, g]) => `<strong>${cap(human(k))}</strong> (${g.length}): ${top(g)}`).join("<br>")}</p><p class="small muted">City is written in only ${D.stats.city_known} items. Household type (${D.stats.household_known}) and acquisition channel (${D.stats.channel_known}) almost never are. The survey skews to Bengaluru and families with elders.</p>`; })(), ids: ids(c.filter((r) => r.emergent_theme === "diagnosis_distrust" || r.emergent_theme === "property_damage")) },
    { q: "Which unmet needs recur, and why might satisfied customers still not return?", s: 2, a: "Reaching a human, confidence a fix will last, and continuity with a known professional. Satisfied non-returners are almost invisible in public data.", body: (() => { const g = unmetGroups(c); return `${bars(sorted(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length]))).map(([k, v]) => [k, v, k]), { unit: "items" })}<p>Only ${D.stats.satisfied_non_returners.length} public item shows a satisfied customer who did not return. The survey fills part of the gap: ${rel?.counts?.["They were a one-time provider; I did not keep their details"] ?? "?"} kept no link to the professional, and the improvements picked most were:</p>${svbars(improve)}`; })(), ids: ids(c.filter((r) => (r.unmet_needs || []).length)) },
  ];
}
SEC.questions = () => `<section class="block" id="questions"><div class="wrap">
  <p class="eyebrow">8 answers</p>
  <h2>The eight discovery questions, answered</h2>
  <p class="lede">Each card gives a short answer and an evidence-strength rating. Open it for the full answer and the quotes behind it. Survey figures come from the researcher's ${D.survey?.n_responses}-person survey, a small self-reported sample.</p>
  <div class="grid">${QUESTIONS().map((x, i) => `<details class="qcard"><summary><span class="qn">${i + 1}</span><span><span class="qq">${esc(x.q)}</span><div class="qa">${strength(x.s)}${esc(x.a)}</div></span><span class="chev" aria-hidden="true">⌄</span></summary>
    <div class="qbody">${x.body}${x.ids.length ? `<h3 style="margin-top:18px;font-size:16px">Supporting quotes</h3>${x.ids.map((id) => evCard(D.byId[id], { labels: false })).join("")}` : ""}</div></details>`).join("")}</div>
</div></section>`;

// ---------------- journey explorer
const STAGES = [["service_completion", "Job done"], ["post_service", "After the visit"], ["need_recognition", "Next need appears"], ["consideration", "Choosing who to call"], ["booking", "Booking"], ["service_delivery", "The visit"], ["support", "Support"]];
SEC.journey = () => {
  const c = pool(), inStage = c.filter((r) => r.journey_stage === S.stage);
  const counts = wcount(inStage, themesOf), n = Object.values(wcount(inStage, () => "x"))[0] || 0;
  const entries = sorted(counts).map(([k, v]) => [k, v, tl(k), VCOL[VAL(k)]]);
  return `<section class="block" id="journey"><div class="wrap">
    <p class="eyebrow">Journey explorer</p>
    <h2>What customers talk about, step by step</h2>
    <p class="lede">Pick a stage of the journey. Bars show how many items raise each theme there. Click a bar to read the quotes. Stages with little evidence are gaps in what people post, not proof that nothing happens.</p>
    <div class="stages" role="group" aria-label="Journey stage">${STAGES.map(([id, l]) => `<button data-act="stage" data-v="${id}" aria-pressed="${S.stage === id}">${l}<span class="k">${c.filter((r) => r.journey_stage === id).length}</span></button>`).join("")}</div>
    <div class="row" style="justify-content:space-between"><div class="legend">${Object.entries(VLAB).map(([k, l]) => `<span><i style="background:${VCOL[k]}"></i>${l}</span>`).join("")}</div>
      <div class="seg" role="group" aria-label="Bias view"><button data-act="bias" data-v="collected" aria-pressed="${S.bias === "collected"}">As collected</button><button data-act="bias" data-v="adjusted" aria-pressed="${S.bias === "adjusted"}" ${targetMix() ? "" : "disabled title='Needs a reference star mix (see Findings)'"}>Star-weighted</button></div></div>
    ${inStage.length < 8 ? `<div class="gapnote">Evidence gap: only ${inStage.length} item${inStage.length === 1 ? "" : "s"} at this stage. ${["need_recognition", "consideration"].includes(S.stage) ? "People rarely post about noticing a need or choosing whom to call, so this stage needs interviews. Ask the Desk what the survey says." : ""}</div>` : ""}
    ${entries.length ? bars(entries, { denom: n, act: "theme-quotes" }) : ""}
    <p class="tiny faint" style="margin-top:12px">${n ? `${fmt(n)} items at this stage${weights(inStage) ? " (star-weighted)" : ""}. Items can carry several themes, so bars can add up to more than the total.` : ""}</p>
  </div></section>`;
};

// ---------------- who's different
function outcome(r) { if (RET_POS.includes(r.repeat_status)) return "Came back"; if (RET_NEG.includes(r.repeat_status)) return (r.alternatives || []).length ? "Switched" : "Stopped"; return "Can't tell"; }
const OUT = ["Came back", "Stopped", "Switched", "Can't tell"], OCOL = ["var(--praise)", "var(--problem)", "var(--s5)", "var(--rule)"];
SEC.segments = () => {
  const c = pool();
  const groups = {
    return: { label: "Satisfied vs unhappy", g: [["Satisfied (positive or mixed)", c.filter((r) => ["positive", "mixed"].includes(r.sentiment))], ["Unhappy (negative)", c.filter((r) => r.sentiment === "negative")]] },
    type: { label: "Routine services vs repairs", g: [["Routine: cleaning, salon, pest control", c.filter((r) => ["cleaning", "salon_beauty_spa", "pest_control"].includes(r.category))], ["Repairs: AC, appliances, electrician, plumber, carpenter", c.filter((r) => ["ac_appliance_repair", "electrician_plumber_carpenter"].includes(r.category))]] },
    cat: { label: "By category", g: sorted(c.reduce((m, r) => ((m[r.category] = (m[r.category] || 0) + 1), m), {})).filter(([, v]) => v >= 4).map(([k]) => [cap(human(k)), c.filter((r) => r.category === k)]) },
    off: { label: "Outside the app", g: [["Mentions an alternative provider", c.filter((r) => (r.alternatives || []).length)], ["No alternative mentioned", c.filter((r) => !(r.alternatives || []).length)]] },
  };
  const G = groups[S.seg];
  const row = ([name, items]) => { const oc = OUT.map((o) => items.filter((r) => outcome(r) === o).length); return `<div class="bar" title="${esc(name)}: ${OUT.map((o, i) => `${o} ${oc[i]}`).join(", ")}"><span>${esc(name)}</span><span class="track">${oc.map((v, i) => (v ? `<span class="fill" style="width:${(100 * v) / Math.max(1, items.length)}%;background:${OCOL[i]};border-radius:0"></span>` : "")).join("")}</span><span class="val">n=${items.length}</span></div>`; };
  const themeRows = [...new Set(G.g.flatMap(([, it]) => it.flatMap(themesOf)))].map((t) => [t, ...G.g.map(([, it]) => it.filter((r) => themesOf(r).includes(t)).length)]).sort((a, b) => b.slice(1).reduce((x, y) => x + y, 0) - a.slice(1).reduce((x, y) => x + y, 0)).slice(0, 8);
  return `<section class="block" id="segments"><div class="wrap">
    <p class="eyebrow">Who's different</p>
    <h2>Who's different?</h2>
    <p class="lede">Compare groups by what they say happened next. Most public items never say whether the person came back, so "Can't tell" is large on purpose. Silence is never counted as leaving.</p>
    <div class="seg" role="group" aria-label="Segment" style="margin-bottom:18px">${Object.entries(groups).map(([k, v]) => `<button data-act="seg" data-v="${k}" aria-pressed="${S.seg === k}">${v.label}</button>`).join("")}</div>
    <div class="legend">${OUT.map((o, i) => `<span><i style="background:${OCOL[i]}"></i>${o}</span>`).join("")}</div>
    <div class="bars">${G.g.map(row).join("")}</div>
    <h3 style="margin-top:34px">What each group talks about</h3>
    ${table(["Theme", ...G.g.map(([n, it]) => `${esc(n)} <span class="faint">(n=${it.length})</span>`)], themeRows.map(([t, ...v]) => [esc(tl(t)), ...v.map((x, i) => `${x} <span class="faint">${pct(x, G.g[i][1].length) ?? 0}%</span>`)]))}
    <h3 style="margin-top:44px">What reviews can't show: neighbours and society groups</h3>
    <p class="muted">Recommendations from neighbours, apartment WhatsApp groups and the "local guy" happen offline. Only ${c.filter((r) => (r.alternatives || []).some((a) => ["neighbour_or_society_referral", "whatsapp_or_society_group", "local_provider"].includes(a))).length} public items mention them. The survey shows how much happens there:</p>
    <div class="grid g2">${[sq(/who actually did the work/i), sq(/relationship with the professional/i)].filter(Boolean).map((q) => `<div class="card"><h3 style="font-size:17px">${esc(q.question)}</h3>${bars(sorted(q.counts).map(([k, v]) => [k, v, k]), { denom: q.n_answered, unit: "people", color: "var(--s5)" })}</div>`).join("")}</div>
  </div></section>`;
};

// ---------------- opportunities
const LK = "ucde-opp-v2";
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
  const views = { rank: "Ranking", mech: "How they move repeat bookings", unmet: "Unmet needs" };
  let body = "";
  if (S.oppView === "rank") body = `
    <details class="card" id="weights" style="margin-bottom:18px" ${S.wOpen ? "open" : ""}><summary class="small"><strong>Weights</strong> · evidence ${Math.round(W.evidence_strength * 100)}%, retention ${Math.round(W.retention_relevance * 100)}%, value ${Math.round(W.customer_value * 100)}%, control ${Math.round(W.customer_control * 100)}%, feasibility ${Math.round(W.feasibility * 100)}%</summary>
      <div style="margin-top:14px;display:grid;gap:8px">${Object.keys(W).map((k) => `<div class="slider"><label for="w-${k}">${cap(human(k))}</label><input id="w-${k}" type="range" min="0" max="0.6" step="0.05" value="${W[k]}" data-w="${k}"><span class="num">${Math.round(W[k] * 100)}%</span></div>`).join("")}</div>
      <p class="tiny faint">Score = Σ weight × rating ÷ 5 over rated dimensions. <button class="link" data-act="reset-w">Reset to 30/25/20/15/10</button></p>
      ${table(["Dimension", "How to rate (1 weak, 3 mixed, 5 strong)"], Object.entries(D.opportunities.anchors).map(([k, v]) => [cap(human(k)), esc(v)]))}</details>
    ${rated ? "" : `<div class="callout small" style="border-left-color:var(--accent-2)">Only <strong>evidence strength</strong> is scored so far, computed from the data. Rate the other four for each opportunity to complete the ranking. Ratings save in this browser.</div>`}
    <div class="card" style="padding:4px 22px">${ranked.map((o, i) => `<div class="opp"><div class="rank">${i + 1}</div><div>
      <div><strong>${o.id}</strong> ${esc(o.hypothesis)} ${o.emergent ? `<span class="pill ai">emerged from data</span>` : ""}</div>
      <div class="small muted" style="margin-top:4px">${strength(o.ratings.evidence_strength || 0)} ${o.n_support}/${o.n_eligible} items · ${Object.keys(o.source_diversity).length} sources · ${o.counter_ids.length} counter · <button class="link" data-act="opp-quotes" data-id="${o.id}" data-k="supporting_ids">supporting</button>${o.counter_ids.length ? ` · <button class="link" data-act="opp-quotes" data-id="${o.id}" data-k="counter_ids">counter-evidence</button>` : ""}</div>
      ${o.constraint_note ? `<div class="tiny" style="color:var(--warn);margin-top:4px">${esc(o.constraint_note)}</div>` : ""}
      <div class="rates">${dims.map((d) => `<label class="tiny">${cap(human(d))} <select data-rate="${o.id}" data-dim="${d}"><option value="">–</option>${[1, 2, 3, 4, 5].map((v) => `<option ${R[o.id][d] === v ? "selected" : ""}>${v}</option>`).join("")}</select></label>`).join("")}</div></div>
      <div class="score num">${o.ws.score ?? "–"}<div class="tiny faint">${o.ws.complete ? "fully rated" : `${o.ws.scored.length}/5 rated`} · rank ${eqRank.indexOf(o.id) + 1} at equal weights</div></div></div>`).join("")}</div>
    <p class="tiny faint">Rejected by the case constraints: ${D.opportunities.items.filter((o) => o.rejected).map((o) => `${o.id} ${esc(o.hypothesis)} (${o.n_support} items). ${esc(o.rejected)}`).join(" ")}</p>`;
  else if (S.oppView === "mech") body = `<div class="grid g2">${ranked.map((o) => `<div class="card"><p class="eyebrow">${o.id} · ${esc(human(o.journey_stage))}</p><h3>${esc(o.hypothesis)}</h3><p class="muted">${esc(o.retention_mechanism)}</p><p class="small">${o.n_support} supporting, ${o.counter_ids.length} counter. Repeat status of supporters: ${esc(sorted(o.repeat_mix).map(([k, v]) => `${human(k)} ${v}`).join(", "))}.</p></div>`).join("")}</div>`;
  else { const g = unmetGroups(pool()); body = `<p class="muted">Unmet needs the AI extracted, grouped by code with keyword rules. Click to read them.</p>${bars(sorted(Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length]))).map(([k, v]) => [k, v, k]), { act: "unmet-quotes" })}`; }
  return `<section class="block" id="opportunities"><div class="wrap">
    <p class="eyebrow">Opportunities</p>
    <h2>Which opportunities could move repeat bookings?</h2>
    <p class="lede">Each opportunity is a hypothesis with its supporting and contradicting evidence. Evidence strength comes from the data; the rest is judgement you can set. Scores rank what to research next. They are not predicted uplift.</p>
    <div class="seg" role="group" aria-label="Opportunity view" style="margin-bottom:20px">${Object.entries(views).map(([k, v]) => `<button data-act="oppview" data-v="${k}" aria-pressed="${S.oppView === k}">${v}</button>`).join("")}</div>
    ${body}
  </div></section>`;
};

SEC.bias = () => {
  const s = D.stats, c = pool();
  return `<section class="block" id="bias"><div class="wrap">
    <p class="eyebrow">Bias</p>
    <h2>Unhappy people post more, and quiet leavers leave no trace</h2>
    <div class="grid g3" style="margin-top:20px">
      <div class="card"><h3>Negative selection</h3><p class="muted">${pct(c.filter((r) => r.sentiment === "negative").length, c.length)}% of items in view are negative, and Trustpilot alone supplies ${pct(s.by_platform.trustpilot || 0, s.n_items)}%. The star-weighted view corrects the star mix when a reference mix is available. Counts are always shown as n out of N.</p></div>
      <div class="card"><h3>Silent churn</h3><p class="muted">Only ${s.satisfied_non_returners.length} public item describes a satisfied customer who did not come back. Weighting cannot fix people who never post. The survey and interviews with non-returners fill this gap.</p></div>
      <div class="card"><h3>Missing details</h3><p class="muted">Household type and acquisition channel are almost never written. City is mostly Bengaluru where known. Counts are items, not people, and one person may post several times.</p></div>
    </div>
  </div></section>`;
};

// ---------------- validation
const GK = "ucde-golden-v1";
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
const RS_CATS = ["Came back", "Stopped", "Can't tell"];
const sameSet = (x, y) => { const A = [...new Set(x || [])].sort(), B = [...new Set(y || [])].sort(); return A.length === B.length && A.every((v, i) => v === B[i]); };
const G_FIELDS = [["primary_theme", "Main reason", (h, a) => h.primary_theme === a.primary_theme], ["repeat_status", "Came back?", (h, a) => RS_GROUP(h.repeat_status) === RS_GROUP(a.repeat_status)], ["sentiment", "Sentiment", (h, a) => h.sentiment === a.sentiment], ["alternatives", "Alternative used", (h, a) => sameSet(h.alternatives, a.alternatives)]];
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
  if (over.length) out.push([over.length, "Read a return or exit that you didn't see", `The engine called ${over.length} item${over.length > 1 ? "s" : ""} "came back" or "stopped" where you marked "can't tell".`, over[0]]);
  if (under.length) out.push([under.length, "Missed a stated return or exit", `You saw a return or exit in ${under.length} item${under.length > 1 ? "s" : ""} that the engine left as "can't tell".`, under[0]]);
  const th = rows.filter(({ h, a }) => h.primary_theme !== a.primary_theme);
  if (th.length) { const inTags = th.filter(({ h, a }) => (a.secondary_themes || []).includes(h.primary_theme)).length; out.push([th.length, "Picked a different main reason", `${th.length} main-reason disagreements. In ${inTags} of them your reason was still among the engine's other tags.`, th[0]]); }
  const al = rows.filter(({ h, a }) => !sameSet(h.alternatives, a.alternatives));
  if (al.length) out.push([al.length, "Alternatives added or missed", `In ${al.length} item${al.length > 1 ? "s" : ""} the engine's list of alternatives (local person, other app and so on) differed from yours.`, al[0]]);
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
  const dots = m ? rows.map(({ g: it, h, a }) => { const k = G_FIELDS.filter(([, , f]) => f(h, a)).length; return `<span class="gdot k${k}" title="${esc(it.item_id)}: ${k} of 4 fields matched">${k}</span>`; }).join("") : Array.from({ length: nG }, (_, i) => `<span class="gdot empty" title="Item ${i + 1}: waiting for your label">?</span>`).join("");
  const fieldPct = G_FIELDS.map(([, lab, f]) => [lab, m ? Math.round((100 * rows.filter(({ h, a }) => f(h, a)).length) / rows.length) : null]);
  const all = m ? Math.round((100 * rows.reduce((t, { h, a }) => t + G_FIELDS.filter(([, , f]) => f(h, a)).length, 0)) / (rows.length * 4)) : null;
  const k = m ? kappa(rows.map(({ h, a }) => [RS_GROUP(h.repeat_status), RS_GROUP(a.repeat_status)]), RS_CATS) : null;
  const hbar = (lab, v, strong) => `<div class="gbar ${strong ? "all" : ""}"><span>${strong ? `<strong>${lab}</strong>` : lab}</span><i><b style="width:${v ?? 0}%"></b></i><em>${v === null ? "–" : v + "%"}</em></div>`;
  const golden = `<div class="card">
    <h3>Golden set: human vs engine</h3>
    <div class="gdots">${dots}</div>
    <p class="small muted">${m ? `Each dot is one item. The number is how many of 4 fields the engine matched. The engine's labels were fixed on ${esc(D.golden_set.built_at.slice(0, 10))}, before you labelled.` : `Each dot will be one of the ${nG} items, showing how many of 4 fields the engine matched. <strong>Waiting for your blind labels</strong>, so nothing is shown yet. The engine's labels were fixed on ${esc(D.golden_set.built_at.slice(0, 10))}.`}</p>
    ${fieldPct.map(([l, v]) => hbar(l, v)).join("")}${hbar("All fields", all, true)}
    <p class="small muted" style="margin-top:10px">Kappa for "Came back?": <strong>${k === null ? "–" : k.toFixed(2)}</strong> (agreement after allowing for luck; above 0.6 is good).${m ? ` With ${rows.length} items the uncertainty is wide.` : ""}</p></div>`;
  const cell = (h, a) => rows.filter((r) => RS_GROUP(r.h.repeat_status) === h && RS_GROUP(r.a.repeat_status) === a).length;
  const matrix = `<div class="card">
    <h3>Did they come back? Human vs engine</h3>
    <div class="cm"><span class="cm-corner small">Human ↓ / Engine →</span>${RS_CATS.map((c) => `<span class="cm-h">${c}</span>`).join("")}
    ${RS_CATS.map((h) => `<span class="cm-h row">${h}</span>${RS_CATS.map((a) => { const v = m ? cell(h, a) : null; return `<span class="cm-c ${v === null ? "empty" : h === a ? (v ? "agree" : "") : v ? "dis" : ""}">${v === null ? "–" : v}</span>`; }).join("")}`).join("")}</div>
    <p class="small muted">${m ? "The diagonal is agreement. Off the diagonal, you and the engine disagreed." : "Fills in when you freeze your labels."} "Came back" includes stated plans to return; "Stopped" includes stated plans to leave.</p></div>`;
  // where it failed
  const fc = m ? failCards(rows) : [];
  const failed = m ? (fc.length ? `<div class="grid g3">${fc.map(([n, t, d, ex]) => `<div class="card fail"><b class="big">${n}</b><h4>${esc(t)}</h4><p class="small muted">${esc(d)}</p><blockquote class="small">“${esc(ex.g.text.slice(0, 260))}${ex.g.text.length > 260 ? "…" : ""}”<span class="tiny faint">${esc(ex.g.item_id)} · ${esc(human(ex.g.platform))} · you: ${esc(human(ex.h.repeat_status))}, ${esc(tl(ex.h.primary_theme))} · engine: ${esc(human(ex.a.repeat_status))}, ${esc(tl(ex.a.primary_theme))}</span></blockquote></div>`).join("")}</div>` : `<p class="muted">No disagreements on the compared fields.</p>`) : `<div class="card empty-state"><p class="muted small">This fills in from your labels: the three biggest patterns of disagreement, each with a real example. Nothing is shown before then, so no failure is invented.</p></div>`;
  // corrections (real only)
  const corr = [
    guard.length && [`Rejected: cities the reviews never named`, `In ${guard.length} items the AI copied a city from the source tag. The explicit-only rule reset them to "unknown".`, `Items ${guard.map((r) => r.evidence_id).join(", ")}. Stated and inferred locations are now kept apart, so city splits use only what customers wrote.`],
    [`Rejected: ${cs.exclusion_reasons?.outside_window ?? 0} items outside the 18-month window`, `${read} rows read, ${st.n_items} kept. ${cs.exclusion_reasons?.too_short_low_information ?? 0} more were too short to label.`, `The window starts ${esc(cs.window_start || "")}. Old complaints would have overstated problems Urban Company may since have fixed.`],
    [`Corrected: redaction hid ordinary words`, `The booking-ID rule turned "Booking cancelled" into "[booking-id]". IDs must now contain a digit.`, `A unit test guards the rule. Phone numbers, emails and real IDs are still removed.`],
    [`Corrected: reviewer and professional names in the text`, `Some posts began with a name or named a professional. Name patterns and a private list now remove them.`, `A test scans everything published.`],
    [`Corrected: survey answers containing commas were split apart`, `Multi-select answers such as "Pricing, billing or payment transparency" were counted as two options.`, `Split pieces are now joined back into the full option, so the survey counts are right.`],
    [`Rejected: pricing as an opportunity`, `The engine's data supports a price theme (O12), but the case rules out price changes.`, `It stays visible for transparency and is excluded from the ranking.`],
    [`Rejected: simulated interviews as evidence`, `An uploaded interview pack turned out to be simulated conversations.`, `Nothing from it is counted, quoted or shown. Real interview notes will be added once the interviews are run.`],
    ...(D.corrections || []).map((c) => [`Human correction ${esc(c.correction_id)}: ${esc(c.reason)}`, `${esc(c.evidence_id)}: ${esc(JSON.stringify(c.original_ai_output))} → ${esc(JSON.stringify(c.human_correction))}`, esc(c.prompt_or_workflow_change || "")]),
  ].filter(Boolean);
  // labelling form or item table
  const form = m ? `<details class="more"><summary>+ See all ${rows.length} golden-set items</summary>
      <label class="small"><input type="checkbox" data-act="only-dis" ${S.onlyDis ? "checked" : ""}> Only disagreements</label>
      ${table(["Item", "Text", "You", "Engine"], rows.filter(({ h, a }) => !S.onlyDis || G_FIELDS.some(([, , f]) => !f(h, a))).map(({ g: it, h, a }) => [it.item_id, `<span class="small">${esc(it.text.slice(0, 150))}…</span>`, `<span class="small">${esc(human(h.repeat_status))} · ${esc(tl(h.primary_theme))} · ${esc(h.sentiment)}</span>`, `<span class="small">${esc(human(a.repeat_status))} · ${esc(tl(a.primary_theme))} · ${esc(a.sentiment)}</span>`]))}
      <p class="tiny faint"><button class="link" data-act="g-csv">Download comparison CSV</button> · <button class="link" data-act="g-json">Download frozen labels</button></p></details>`
    : `<details class="more" ${done ? "open" : ""}><summary>+ Label the ${nG} golden-set items yourself, blind (${done}/${nG} done)</summary>
      <p class="muted small">Picked by rules (seed ${D.golden_set.seed}) to cover sources, tone, repeat status, alternatives and tricky cases. Use your own judgement and don't open the engine's labels first. When all ${nG} are done, freeze to reveal the comparison.</p>
      ${D.golden_set.items.map((it) => { const cur = g.labels[it.item_id] || {}; const ok = cur.repeat_status && cur.primary_theme && cur.sentiment; return `<div class="ev" data-item="${it.item_id}"><div class="meta">${it.item_id} · ${esc(human(it.platform))}${it.text_kind === "paraphrase" ? " · paraphrase" : ""} ${ok ? `<span class="pill good">labelled</span>` : ""}</div><p class="quote">${esc(it.text)}</p>
        <div class="row">${sel("repeat_status", D.taxonomy.repeat_status, cur.repeat_status)}${sel("primary_theme", themeIds, cur.primary_theme, tl)}${sel("sentiment", D.taxonomy.sentiment, cur.sentiment)}</div>
        ${multi("secondary_themes", themeIds, cur.secondary_themes, tl)}${multi("alternatives", D.taxonomy.alternatives, cur.alternatives)}</div>`; }).join("")}
      <div class="row" style="margin-top:18px"><button class="primary" data-act="freeze" ${done < nG ? "disabled" : ""}>Freeze my labels and reveal the engine's</button><button data-act="g-template">Download as a spreadsheet instead</button><button class="ghost" data-act="g-reset">Clear</button></div></details>`;
  return `<section class="block" id="validation"><div class="wrap">
    <p class="eyebrow">AI evidence log</p>
    <h2>What the AI got right, and where it was wrong</h2>
    <p class="lede">Volume analysed, a blind ${nG}-item test against a human, and ${corr.length} times AI output or a pipeline step was rejected or corrected.</p>
    <div class="tiles">
      <div class="tile"><b>${read || st.n_items}</b><span>rows read</span></div>
      <div class="tile"><b>${st.n_items}</b><span>kept after cleaning</span></div>
      <div class="tile"><b>${tagged}</b><span>tagged by the AI${run ? ` (${esc(run.prompt_version)})` : ""}</span></div>
      <div class="tile"><b>${st.n_quote_verified}/${st.n_core}</b><span>quotes re-found word for word</span></div>
    </div>
    <div class="grid g2" style="margin-top:18px">${golden}${matrix}</div>
    ${form}
    <h3 style="margin-top:40px">Where it failed</h3>
    ${failed}
    <h3 style="margin-top:40px">${corr.length} times AI output or a pipeline step was rejected or corrected</h3>
    <ol class="corr">${corr.map(([t, d, more]) => `<li><details><summary><span><strong>${t}</strong><span class="small muted">${d}</span></span><span class="det">Details →</span></summary><p class="small">${more}</p></details></li>`).join("")}</ol>
    <p class="tiny faint">Full log with run IDs and prompt versions: <a href="${REPO}/blob/main/docs/EVIDENCE_LOG.md">EVIDENCE_LOG.md</a>.</p>
  </div></section>`;
};

SEC.limits = () => `<section class="block" id="limits"><div class="wrap">
  <p class="eyebrow">Limits and next steps</p>
  <h2>What this can't tell you, and what to do next</h2>
  <div class="grid g2" style="margin-top:18px">
    <div class="card"><h3>Limits</h3><ul class="muted">
      <li>Public feedback cannot give the 90-day repeat rate, or how common any problem is.</li>
      <li>${D.stats.n_items} public items is below the 500 to 1,000 target until the app-store and Reddit collection runs.</li>
      <li>${D.stats.by_text_kind.paraphrase || 0} items are paraphrases, not customers' own words.</li>
      <li>The need-recognition and "who to call" moments are almost absent from public posts.</li>
      <li>The survey is small, self-reported and Bengaluru-heavy.</li></ul></div>
    <div class="card"><h3>Next: interviews (5–6 real customers)</h3><ul class="muted">
      <li>Recruit people who booked in the last six months, across more than one category, including some who did <em>not</em> book again.</li>
      <li>Ask: "Walk me through the last time something at home needed doing after your Urban Company visit. Who did you call, and why?"</li>
      <li>Ask: "What did you keep from the visit: a number, a receipt, a name? Did you use it?"</li>
      <li>Ask: "Has a visit ever damaged something or not lasted? What did you do next time?"</li>
      <li>Record total bookings and whether the 90-day window has fully passed.</li></ul></div>
  </div>
</div></section>`;

// ---------------- lab
const LAB = { rows: null, cols: [], map: {}, results: null, step: 0, view: 0, bias: "none", coreOnly: true, model: "zeroshot", mix: [20, 20, 20, 20, 20] };
const LSTEPS = ["Read", "Clean", "Tag", "Verify", "Discover", "Compare", "Validate"];
const ALIASES = { text: ["text", "review", "content", "comment", "feedback", "body", "raw_text", "raw text", "response", "summary (paraphrased)"], date: ["published_at", "date", "at", "created_at", "timestamp"], rating: ["rating", "score", "stars", "rating (1-5)"], url: ["url", "link", "source_url"], service: ["service", "category"] };
const guess = (cols, n) => { const low = cols.map((c) => c.toLowerCase().trim()); for (const x of n) { const i = low.indexOf(x); if (i >= 0) return cols[i]; } return ""; };
SEC.lab = () => `<section class="block" id="lab"><div class="wrap">
  <p class="eyebrow">Try it</p>
  <h2>Run the engine on your own reviews</h2>
  <p class="lede">Drop a CSV, Excel, JSON or plain-text file, or paste reviews one per line. Everything runs in this browser and nothing is uploaded. Results are marked <span class="pill ai">live</span> and kept apart from the published dataset.</p>
  <div class="grid g2">
    <div><div class="drop" id="drop"><p><strong>Drop a file here</strong> or <label for="file" style="color:var(--accent-2);text-decoration:underline;cursor:pointer">choose one</label></p><input id="file" type="file" accept=".csv,.xlsx,.xls,.json,.txt" hidden><p class="tiny faint">CSV · XLSX · JSON · TXT, up to 300 rows</p></div>
      <label for="paste" style="display:block;margin-top:12px">Or paste reviews (one per line)</label><textarea id="paste"></textarea>
      <div id="lab-map"></div></div>
    <div class="card">
      <label class="field">AI model<select id="lab-model"><option value="zeroshot">Zero-shot classifier (about 90 MB, any modern browser)</option>${AI.MODELS.llmOptions.map((m) => `<option value="${m.id}" ${AI.hasWebGPU() ? "" : "disabled"}>${esc(m.label)}${AI.hasWebGPU() ? "" : ": needs WebGPU"}</option>`).join("")}</select></label>
      <fieldset style="border:0;padding:0;margin:14px 0"><legend class="small muted">Bias correction</legend>
        <label class="small"><input type="radio" name="lb" value="none" checked> None</label><br>
        <label class="small"><input type="radio" name="lb" value="ref" ${targetMix() ? "" : "disabled"}> Match the reference star mix ${targetMix() ? "" : "(not available yet)"}</label><br>
        <label class="small"><input type="radio" name="lb" value="custom"> Custom star mix (%):</label> ${[1, 2, 3, 4, 5].map((s, i) => `<input aria-label="${s} star %" class="mixin" data-i="${i}" type="number" min="0" max="100" value="${LAB.mix[i]}" style="width:62px">`).join("")}</fieldset>
      <label class="small"><input type="checkbox" id="lab-core" checked> Core categories only (drop InstaHelp and Native)</label>
      <div class="row" style="margin-top:16px"><button class="primary" data-act="lab-run">Run the seven steps</button></div></div>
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
    () => `<h3>1 · Read</h3><p>${r.read} rows read from your input. Column used for text: <strong>${esc(LAB.map.text)}</strong>.</p>`,
    () => `<h3>2 · Clean</h3><p>${r.kept.length} kept, ${r.rejected.length} removed, ${r.kept.reduce((a, x) => a + x.redactions, 0)} phone numbers or emails redacted.</p>${r.rejected.length ? table(["Row", "Reason"], r.rejected.slice(0, 30).map(([a, b]) => [a, esc(b)])) : ""}`,
    () => `<h3>3 · Tag</h3>${r.error ? `<p class="pill bad">Model failed to load: ${esc(r.error)}</p><p class="small">Nothing was tagged. Try the zero-shot model, or check your connection.</p>` : LAB.step < 3 ? `<p id="lab-progress" class="muted">Loading the model and tagging…</p>` : `<p>${tagged.length} of ${r.kept.length} items tagged by <code>${esc(tagged[0]?.model_version || "")}</code>${r.kept.some((x) => x.error) ? `, ${r.kept.filter((x) => x.error).length} failed` : ""}.</p>${tagged.slice(0, 5).map((x) => evCard(x)).join("")}`}`,
    () => `<h3>4 · Verify</h3><p>${tagged.filter((x) => x.quote_verified).length} of ${tagged.length} supporting quotes found word for word. ${tagged.filter((x) => x.problems?.length).length} outputs had schema problems that code fixed or flagged.</p>${table(["Item", "Problems"], tagged.filter((x) => x.problems?.length).slice(0, 20).map((x) => [x.evidence_id, esc(x.problems.join("; "))]))}`,
    () => `<h3>5 · Discover</h3><p>Themes across your ${tagged.length} items${w ? " (star-weighted)" : ""}:</p>${bars(sorted(wc(themesOf)).map(([k, v]) => [k, v, tl(k), VCOL[VAL(k)]]), { denom: tagged.length })}`,
    () => { const any = wc(themesOf); const opp = D.opportunities.items.filter((o) => !o.rejected).map((o) => [o.id + " " + o.hypothesis.slice(0, 70) + "…", any[o.theme] || 0]).filter(([, v]) => v).sort((a, b) => b[1] - a[1]); return `<h3>6 · Compare</h3><p>How your file supports each opportunity:</p>${opp.length ? bars(opp.map(([k, v]) => [k, v, k]), { denom: tagged.length }) : "<p class='muted'>None of the opportunity themes appear.</p>"}`; },
    () => `<h3>7 · Validate</h3><p>Live labels are unreviewed. Check a few by hand, and use the golden set above to measure agreement. Repeat status found: ${esc(sorted(wc((x) => x.repeat_status)).map(([k, v]) => `${human(k)} ${fmt(v)}`).join(", "))}.</p><div class="row"><button data-act="lab-csv">Download results (CSV)</button><button data-act="lab-json">JSON</button></div>`,
  ];
  const last = LAB.step >= 3 ? 6 : LAB.step;
  LAB.view = Math.max(0, Math.min(LAB.view, last));
  out.innerHTML = `<div class="stepper">${LSTEPS.map((s, i) => `<span class="${i === LAB.view ? "on" : i <= last ? "done" : ""}">${i + 1} ${s}</span>`).join("")}</div>
    <div class="card">${panels[LAB.view]()}<div class="row" style="margin-top:16px;justify-content:space-between"><button data-act="lab-back" ${LAB.view === 0 ? "disabled" : ""}>← Back</button><button class="primary" data-act="lab-next" ${LAB.view >= last ? "disabled" : ""}>Next →</button></div></div>`;
}

SEC.foot = () => `<footer class="foot"><div class="wrap">
  <div class="row" style="gap:8px;margin-bottom:14px"><strong style="margin-right:8px">Downloads</strong>
    <button class="small" data-act="x-ev">Evidence (CSV)</button><button class="small" data-act="x-evj">Evidence (JSON)</button><button class="small" data-act="x-opp">Opportunities (CSV)</button><button class="small" data-act="x-stats">Statistics (JSON)</button><button class="small" data-act="x-slide">Slide summary</button></div>
  <p>Independent student research for a NextLeap case study. Not affiliated with Urban Company. Public pages only; no logged-in pages were accessed. Personal details are redacted, and survey answers are published only as totals. <a href="${REPO}/blob/main/docs/EVIDENCE_LOG.md">AI evidence log</a> · <a href="${REPO}">Source code</a></p>
</div></footer>`;

// ======================================================= render + events
// Views: one tab at a time, so people switch instead of scrolling.
const TABS = [
  ["overview", "Overview", ["top", "dash"], "c1"], ["desk", "Ask the Desk", ["desk"], "c5"], ["findings", "Key findings", ["findings"], "c2"], ["method", "How it works", ["method"], "c3"],
  ["questions", "8 answers", ["questions"], "c4"], ["journey", "Journey", ["journey"], "c2"], ["segments", "Who's different", ["segments"], "c3"], ["interviews", "Interviews", ["interviews"], "c5"],
  ["opportunities", "Opportunities", ["opportunities"], "c4"], ["bias", "Bias", ["bias"], "c2"], ["validation", "AI evidence log", ["validation"], "c5"],
  ["limits", "Limits", ["limits"], "c1"], ["lab", "Try it", ["lab"], "c3"],
];
const ORDER = [...TABS.flatMap((t) => t[2]), "foot"];
const tabOf = (id) => TABS.find((t) => t[0] === id || t[2].includes(id))?.[0];
function render(only) {
  const page = $("#page");
  if (!only) {
    page.innerHTML = TABS.map(([id, , secs, col]) => `<div class="view ${col}" data-view="${id}" role="tabpanel" hidden>${secs.map((k) => `<div data-sec="${k}">${safe(k)}</div>`).join("")}</div>`).join("") + `<div data-sec="foot">${safe("foot")}</div>`;
    $("#nav").innerHTML = TABS.map(([id, label, , col]) => `<li><a href="#${id}" class="${col}" data-tab="${id}" role="tab">${label}</a></li>`).join("");
    showTab(); return;
  }
  for (const k of [].concat(only)) { const el = page.querySelector(`[data-sec="${k}"]`); if (el) el.innerHTML = safe(k); }
}
function showTab(scroll = false) {
  const h = decodeURIComponent(location.hash.slice(1)) || "overview", id = tabOf(h) || (document.getElementById(h) ? tabOf(document.getElementById(h).closest("[data-view]")?.dataset.view) : null) || "overview";
  document.querySelectorAll("[data-view]").forEach((v) => (v.hidden = v.dataset.view !== id));
  document.querySelectorAll("#nav a").forEach((a) => { const on = a.dataset.tab === id; a.classList.toggle("active", on); a.setAttribute("aria-selected", on); if (on) a.scrollIntoView({ block: "nearest", inline: "nearest" }); });
  if (scroll) { const target = document.getElementById(h); if (target && !TABS.some((t) => t[0] === h) && !TABS.find((t) => t[0] === id)[2].includes(h)) target.scrollIntoView(); else window.scrollTo(0, 0); }
}
window.addEventListener("hashchange", () => showTab(true));
function safe(k) { try { return SEC[k](); } catch (e) { console.error(e); return `<div class="wrap"><p class="pill bad">The ${k} section failed to render: ${esc(e.message)}</p></div>`; } }
const DATA_SECS = ["top", "dash", "findings", "questions", "journey", "segments", "opportunities", "bias"];
const EV_COLS = ["evidence_id", "source_id", "platform", "source_url", "published_at", "rating", "text_kind", "raw_text", "core", "category", "city_display", "city_source", "journey_stage", "sentiment", "repeat_status", "primary_theme", "secondary_themes", "emergent_theme", "contradicts_themes", "need_trigger", "alternatives", "barriers", "unmet_needs", "expectations", "supporting_quote", "quote_verified", "interpretation", "evidence_type", "confidence", "needs_review", "model_version", "prompt_version", "validation_status"];
function slide() {
  oppState(); const s = D.stats, g = goldenSummary();
  const top = D.opportunities.items.filter((o) => !o.rejected).map((o) => ({ ...o, ws: weightedScore(R[o.id], W) })).sort((a, b) => (b.ws.score ?? -1) - (a.ws.score ?? -1) || b.n_support - a.n_support).slice(0, 3);
  return `# UC Discovery Engine\n\n**Inputs:** ${s.n_items} public feedback items from ${Object.keys(s.by_platform).length} platforms (${s.n_core} in the core set), plus a ${D.survey?.n_responses}-person survey and ${D.business_context?.items?.length ?? 0} business-context sources kept separate.\n\n**AI + checks:** schema-bound AI tagging (prompt classify-v1.0) → taxonomy and explicit-only checks → word-for-word quote verification (${s.n_quote_verified}/${s.n_core}) → deterministic counts and evidence-strength scoring. "Ask the Desk" answers questions from the same data with source tags and confidence.\n\n**Top opportunities (hypotheses, not measured uplift):**\n${top.map((o) => `- ${o.id}: ${o.hypothesis} (${o.n_support}/${o.n_eligible} items, ${Object.keys(o.source_diversity).length} sources, ${o.counter_ids.length} counter, strength ${o.ratings.evidence_strength}/5)`).join("\n")}\n\n**Validation:** ${g ? `${g.headline} human–AI agreement on ${g.m.n} blind golden-set items` : "golden set awaiting blind human labels"}.\n\n**Limits:** ${pct(s.sentiment.negative, s.n_core)}% negative, silent leavers absent, ${s.by_text_kind.paraphrase || 0} paraphrased items. Public feedback cannot estimate the 90-day rate.\n\n**Engine:** https://gangulapallavi.github.io/UC-Discovery-Engine-NL/\n`;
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
    stage: () => { S.stage = v; render("journey"); },
    "theme-quotes": () => quotesDrawer(`${tl(b.dataset.key)} · ${STAGES.find((s) => s[0] === S.stage)[1]}`, pool().filter((r) => r.journey_stage === S.stage && themesOf(r).includes(b.dataset.key))),
    seg: () => { S.seg = v; render("segments"); },
    oppview: () => { S.oppView = v; render("opportunities"); },
    "opp-quotes": () => { const o = D.opportunities.items.find((x) => x.id === b.dataset.id); quotesDrawer(`${o.id} · ${b.dataset.k === "counter_ids" ? "counter-evidence" : "supporting evidence"}`, o[b.dataset.k].map((id) => D.byId[id]).filter(Boolean), o.hypothesis); },
    "unmet-quotes": () => quotesDrawer(b.dataset.key, (unmetGroups(pool())[b.dataset.key] || []).map((id) => D.byId[id])),
    "reset-w": () => { W = { ...D.opportunities.weights }; saveOpp(); S.wOpen = true; render("opportunities"); },
    "close-drawer": closeDrawer,
    "desk-ask": () => deskAsk(b.dataset.q),
    "desk-go": () => { location.hash = "#desk"; deskAsk(b.dataset.q); },
    chip: () => { const art = b.closest("[id^=ans-]"); const ans = art ? DESK.answers[+art.id.slice(4)] : null; if (ans?.chips[b.dataset.id]) openDrawer(`${b.dataset.id} · ${ans.chips[b.dataset.id].title}`, Desk.chipHTML(ans, b.dataset.id)); },
    "desk-copy": async () => { try { await navigator.clipboard.writeText(Desk.plainText(DESK.answers[+b.dataset.i])); b.textContent = "✓ Copied"; } catch { b.textContent = "Copy failed"; } },
    "desk-sources": () => openDrawer("Sources for this answer", Desk.sourcesHTML(DESK.answers[+b.dataset.i])),
    freeze: () => { const g = gload(); g.frozen = true; g.frozen_at = new Date().toISOString(); gsave(g); render(["validation", "top", "dash"]); },
    "g-reset": () => { if (!gload().frozen) { localStorage.removeItem(GK); render("validation"); } },
    "g-template": () => download("golden_set_labelling.csv", toCSV(D.golden_set.items.map((g) => ({ ...g, human_repeat_status: "", human_primary_theme: "", human_secondary_themes: "", human_sentiment: "", human_alternatives: "" })), ["item_id", "evidence_id", "source_url", "text", "human_repeat_status", "human_primary_theme", "human_secondary_themes", "human_sentiment", "human_alternatives"]), "text/csv"),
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
    const done = Object.values(g.labels).filter((l) => l.repeat_status && l.primary_theme && l.sentiment).length; const f = $('[data-act="freeze"]'); if (f) f.disabled = done < D.golden_set.items.length;
  }
  if (t.id === "file" && t.files[0]) handleFile(t.files[0]);
});
async function handleFile(f) { try { const rows = await readFile(f); if (!rows.length) throw new Error("no rows found"); labLoad(rows); } catch (err) { $("#lab-map").innerHTML = `<p class="pill bad">Could not read the file: ${esc(err.message)}</p>`; } }
document.addEventListener("dragover", (e) => { const d = e.target.closest?.("#drop"); if (d) { e.preventDefault(); d.classList.add("over"); } });
document.addEventListener("dragleave", (e) => e.target.closest?.("#drop")?.classList.remove("over"));
document.addEventListener("drop", (e) => { const d = e.target.closest?.("#drop"); if (d) { e.preventDefault(); d.classList.remove("over"); if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); } });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });
loadData().then(() => {
  Desk.initDesk({ D, pool, tl, human, cap, sorted, evCard, bars, table, pct, unmetGroups, golden: goldenSummary, openDrawer, scopeLabel: () => (S.scope === "core" ? "core categories, India" : "all reviews"), interviews: () => (D.interviews?.items?.length ? D.interviews : null) });
  render(); if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}).catch((e) => { $("#page").innerHTML = `<div class="wrap" style="padding:80px 0"><p class="pill bad">Could not load the evidence base: ${esc(e.message)}</p><p>If you opened index.html from disk, serve the folder instead (see README).</p></div>`; });
