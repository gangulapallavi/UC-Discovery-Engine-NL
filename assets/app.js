import { esc, toCSV, themesOf, quoteVerified, bm25Index, cosine, agreement, microF1, wilson, pct, weightedScore, validateLabel } from "./core.js";
import * as AI from "./ai.js";

// ---------------------------------------------------------------- data
const D = {};
const FILES = ["taxonomy", "evidence", "stats", "opportunities", "survey", "run_log", "cleaning_stats", "corrections", "golden_set", "business_context"];
async function loadData() {
  await Promise.all(FILES.map(async (f) => { try { D[f] = await fetch(`data/${f}.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)); } catch { D[f] = null; } }));
  try { D.golden_human = await fetch("data/golden_human_labels.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)); if (!D.golden_human?.labels) D.golden_human = null; } catch { D.golden_human = null; }
  D.byId = Object.fromEntries(D.evidence.map((r) => [r.evidence_id, r]));
  D.themeLabel = Object.fromEntries(D.taxonomy.themes.map((t) => [t.id, t.label]));
  D.session = []; // items analysed live in this browser session (never uploaded anywhere)
}
const tl = (id) => (id?.startsWith("emergent:") ? "Emergent: " + id.slice(9).replace(/_/g, " ") : D.themeLabel[id] || id);
const human = (s) => String(s ?? "unknown").replace(/_/g, " ");
const core = () => D.evidence.filter((r) => r.core);
const count = (arr, f) => arr.reduce((m, x) => { for (const k of [].concat(f(x) ?? [])) m[k] = (m[k] || 0) + 1; return m; }, {});
const sorted = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]);
const RET_POS = ["completed_repeat", "intent_to_return"], RET_NEG = ["explicit_non_repeat", "intent_not_to_return"];

// ---------------------------------------------------------------- small UI kit
const $ = (s, el = document) => el.querySelector(s);
const view = () => $("#view");
let tip;
function tooltip(e, text) { if (!tip) { tip = document.createElement("div"); tip.className = "tooltip"; document.body.append(tip); } tip.textContent = text; tip.style.display = "block"; tip.style.left = Math.min(e.clientX + 12, innerWidth - 290) + "px"; tip.style.top = e.clientY + 12 + "px"; }
document.addEventListener("mouseout", (e) => { if (tip && e.target.closest?.("[data-tip]")) tip.style.display = "none"; });
document.addEventListener("mousemove", (e) => { const t = e.target.closest?.("[data-tip]"); if (t) tooltip(e, t.dataset.tip); });

function bars(entries, { denom, onClick, max, unit = "items" } = {}) {
  const m = max ?? Math.max(1, ...entries.map((e) => e[1]));
  return `<div class="bars" role="list">${entries.map(([k, v, label]) => `
    <div class="bar" role="listitem" data-tip="${esc(`${label || k}: ${v} ${unit}${denom ? ` of ${denom} (${pct(v, denom)}%)` : ""}`)}">
      <span>${onClick ? `<button class="link" data-act="${onClick}" data-key="${esc(k)}">${esc(label || k)}</button>` : esc(label || k)}</span>
      <span class="track"><span class="fill" style="width:${(100 * v) / m}%"></span></span>
      <span class="val">${v}${denom ? ` · ${pct(v, denom)}%` : ""}</span></div>`).join("")}</div>`;
}
const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"];
function stack(rows, keys, labels) { // rows: [name, {key:count}]
  return `<div class="legend">${keys.map((k, i) => `<span><i style="background:${SERIES[i]}"></i>${esc(labels[i])}</span>`).join("")}</div>
  <div class="bars">${rows.map(([name, c]) => { const tot = keys.reduce((s, k) => s + (c[k] || 0), 0) || 1; return `
    <div class="bar"><span>${esc(name)}</span><span class="track stack">${keys.map((k, i) => (c[k] ? `<span class="seg" data-tip="${esc(`${name}: ${labels[i]} ${c[k]} of ${tot}`)}" style="width:${(100 * c[k]) / tot}%;background:${SERIES[i]}"></span>` : "")).join("")}</span><span class="val">n=${tot}</span></div>`; }).join("")}</div>`;
}
function table(cols, rows) {
  return `<div class="tablewrap"><table><thead><tr>${cols.map((c) => `<th scope="col">${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function download(name, content, type = "text/plain") {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([content], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function highlight(text, quote) {
  const t = esc(text); if (!quote) return t;
  const q = esc(quote); const i = t.toLowerCase().indexOf(q.toLowerCase());
  return i < 0 ? t : t.slice(0, i) + "<mark>" + t.slice(i, i + q.length) + "</mark>" + t.slice(i + q.length);
}
function evCard(r, { showAI = true } = {}) {
  const pills = [
    `<span class="pill">${esc(human(r.platform))}</span>`,
    r.text_kind === "paraphrase" ? `<span class="pill warn" title="Researcher's paraphrase of a public post, not the customer's own words">paraphrase</span>` : `<span class="pill good">customer's words</span>`,
    r.core ? "" : `<span class="pill">not in core set</span>`,
  ];
  const ai = showAI && r.ai_labelled ? `<div class="small">
      <span class="pill ai" title="AI label">${esc(tl(r.primary_theme))}</span>${(r.secondary_themes || []).map((t) => `<span class="pill">${esc(tl(t))}</span>`).join("")}
      ${r.emergent_theme ? `<span class="pill ai">emergent: ${esc(human(r.emergent_theme))}</span>` : ""}
      <span class="pill">repeat: ${esc(human(r.repeat_status))}</span><span class="pill">${esc(r.sentiment)}</span><span class="pill">${esc(human(r.category))}</span>
      ${(r.alternatives || []).map((a) => `<span class="pill">alt: ${esc(human(a))}</span>`).join("")}
      ${(r.contradicts_themes || []).map((a) => `<span class="pill bad">counter to: ${esc(tl(a))}</span>`).join("")}
      ${r.needs_review ? `<span class="pill warn">needs review</span>` : ""}${r.validation_status === "corrected" ? `<span class="pill good">human-corrected</span>` : ""}
      <div class="muted">AI interpretation: ${esc(r.interpretation || "")} <span class="pill">${esc(r.evidence_type)}</span><span class="pill">conf: ${esc(r.confidence)}</span></div></div>` : "";
  return `<article class="ev" id="ev-${r.evidence_id}">
    <div class="meta"><strong>${r.evidence_id}</strong> · ${esc(r.published_at || "undated")} · ${r.rating ? esc(r.rating) + "★ · " : ""}${esc(r.city_display && r.city_display !== "unknown" ? r.city_display + (r.city_source === "source_metadata" ? " (source tag)" : "") : "city unknown")} · ${r.source_url ? `<a href="${esc(r.source_url)}" target="_blank" rel="noopener noreferrer">source</a>` : "no URL"} ${pills.join("")}</div>
    <p class="quote">${highlight(r.raw_text, r.quote_verified ? r.supporting_quote : "")}</p>${ai}</article>`;
}

// ---------------------------------------------------------------- AI status bar
AI.onStatus((s) => {
  const parts = Object.entries(s).map(([k, v]) => {
    const name = { embed: "Embeddings", nli: "Zero-shot classifier", llm: "In-browser LLM" }[k];
    if (v.state === "loading") return `${name} <code>${esc(v.label)}</code> loading ${v.pct ?? 0}%<div class="progress"><div style="width:${v.pct ?? 0}%"></div></div>`;
    if (v.state === "ready") return `${name} <code>${esc(v.label)}</code> <span class="pill good">ready, running in this browser</span>`;
    return `${name} <span class="pill bad">failed</span> ${esc(v.error)} <button data-act="retry-${k}">Retry</button>`;
  });
  $("#ai-status").innerHTML = parts.join(" · ");
});

// ---------------------------------------------------------------- views
const V = {};

V.overview = () => {
  const s = D.stats, c = core(), months = Object.keys(s.by_month).filter((m) => m !== "undated");
  const neg = s.sentiment.negative || 0, n = s.n_core;
  const survNoIssue = D.survey?.questions.find((q) => /issues have you personally faced/i.test(q.question));
  const noIssue = survNoIssue?.counts?.["No issues faced"];
  const opps = D.opportunities.items.filter((o) => !o.rejected).sort((a, b) => (b.ratings.evidence_strength || 0) - (a.ratings.evidence_strength || 0) || b.n_support - a.n_support);
  const gs = goldenSummary();
  const retKnown = c.filter((r) => r.repeat_status !== "unknown").length;
  return `
  <h1>What stops a customer's next booking?</h1>
  <p class="lede">An AI research engine that reads public Urban Company feedback, tags behaviour (not just sentiment), checks every quote against its source, and compares opportunities that could move <strong>90-day repeat bookings</strong>. All numbers on this site are computed from the data files in the repository.</p>
  <div class="callout"><strong>The metric.</strong> For a chosen month, each customer whose first completed booking that month is in a core category (InstaHelp excluded) is an anchor, counted once. Success = any later completed booking, any category, within 90 days; redos, warranty claims and refunded bookings do not count. <em>Public reviews cannot measure this rate.</em> They can only show why people say they do or do not come back.</div>
  <div class="grid g4">
    <div class="card tile"><div class="num">${s.n_items}</div><div class="lbl">feedback items after cleaning (${D.cleaning_stats?.exclusion_reasons ? Object.values(D.cleaning_stats.exclusion_reasons).reduce((a, b) => a + b, 0) : 0} excluded)</div></div>
    <div class="card tile"><div class="num">${n}</div><div class="lbl">in the core analysis set (India, core categories)</div></div>
    <div class="card tile"><div class="num">${Object.keys(s.by_platform).length}</div><div class="lbl">platforms · ${months[0] || "?"} to ${months.at(-1) || "?"} · ${s.undated} undated</div></div>
    <div class="card tile"><div class="num">${pct(s.n_quote_verified, s.n_core)}%</div><div class="lbl">AI supporting quotes verified as exact excerpts</div></div>
    <div class="card tile"><div class="num">${retKnown}</div><div class="lbl">core items that say anything about coming back (${pct(retKnown, n)}%)</div></div>
    <div class="card tile"><div class="num">${gs ? gs.headline : "Pending"}</div><div class="lbl">${gs ? "human vs AI agreement, golden set" : "golden set: awaiting blind human labels"}</div></div>
  </div>
  <div class="callout warn"><strong>Loud reviews exaggerate problems.</strong> ${pct(neg, n)}% of core public items are negative. Yet in the researcher's own survey, ${noIssue ?? "?"} of ${D.survey?.n_responses ?? "?"} recent customers said they faced <em>no issues</em>. Public feedback over-represents complaints, and customers who quietly stop booking leave no trace (silent churn). Treat theme frequencies as a map of what people complain about, not as how common each problem is. ${s.bias ? "" : "Star-rating re-weighting is not yet available because no Play Store rating distribution was collected (see Evidence log)."}</div>
  <h2>What the evidence says so far</h2>
  <div class="grid g3">${observations().map((o) => `<div class="card"><h3>${esc(o.title)}</h3><p>${o.body}</p><p class="small muted">${o.basis}</p></div>`).join("")}</div>
  <h2>Opportunity areas, by evidence strength</h2>
  <p class="muted small">Evidence strength is computed from the data. Customer value, retention relevance, control and feasibility are judgement calls, and you can rate them on the <a href="#opportunities">Opportunities</a> page. Nothing here is a measured uplift.</p>
  ${table(["Opportunity", "Support (n/N)", "Counter", "Sources", "Evidence strength"], opps.slice(0, 8).map((o) => [esc(o.hypothesis), `${o.n_support}/${o.n_eligible}`, o.counter_ids.length, Object.keys(o.source_diversity).length, o.ratings.evidence_strength ? o.ratings.evidence_strength + "/5" : "none"]))}
  <h2>How the engine works</h2>
  <ol class="small">
    <li><strong>Collect</strong> public feedback (researcher dataset now; Play Store, App Store and Reddit collectors are in <code>scripts/</code>). Company letters and earnings calls are kept separate as business context.</li>
    <li><strong>Clean</strong>: 18-month window, too-short and off-topic items removed, exact and near duplicates removed, phone numbers, emails, booking IDs and names redacted.</li>
    <li><strong>AI extraction</strong>: each item gets structured labels (expectations, triggers, barriers, alternatives, unmet needs, repeat status, themes, counter-evidence) under <a href="prompts/classify_v1.md">a versioned prompt</a>.</li>
    <li><strong>Verify</strong>: code checks schema and taxonomy, rejects stated cities that are not in the text, and confirms each quote is an exact excerpt.</li>
    <li><strong>Compare</strong>: deterministic code counts support, counter-evidence and source spread, then scores opportunities.</li>
    <li><strong>Validate</strong>: a blind 20-item human golden set measures agreement; every correction is logged.</li>
  </ol>`;
};

function observations() {
  const c = core(), n = c.length, s = D.stats;
  const any = s.any_theme, tb = (id) => any[id] || 0;
  const out = [];
  const top = sorted(any).filter(([k]) => k !== "convenience_value" && k !== "other_emergent").slice(0, 3);
  out.push({ title: "Reliability and quality dominate complaints", body: top.map(([k, v]) => `${esc(tl(k))}: <strong>${v}/${n}</strong>`).join("; ") + ".", basis: "Counts of core items carrying the theme (multi-label, so shares can add up to more than 100%). This is a negativity-skewed sample." });
  const dmg = any["emergent:property_damage"] || 0;
  if (dmg) out.push({ title: "Emergent: fear of property damage", body: `<strong>${dmg}</strong> core items describe damage to fittings, floors or appliances, mostly in bathroom cleaning. This theme was not among the starting hypotheses.`, basis: "Proposed by the AI as an emergent theme and kept after review. Validate in interviews." });
  const sw = c.filter((r) => (r.alternatives || []).length);
  out.push({ title: "Where customers go instead", body: sorted(count(sw, (r) => r.alternatives)).map(([k, v]) => `${esc(human(k))} ${v}`).join(", ") + ` (${sw.length}/${n} items mention an alternative).`, basis: "Alternatives are rarely written about publicly. The survey shows the off-app path more clearly (see Journey)." });
  const sat = s.satisfied_non_returners.length, hyp = ["unrecognised_need", "interval_uncertainty", "maintenance_visibility"].reduce((a, k) => a + tb(k), 0);
  out.push({ title: "The quiet hypotheses barely show up", body: `Need-recognition themes (unrecognised need, interval uncertainty, maintenance visibility) appear in only <strong>${hyp}</strong> item${hyp === 1 ? "" : "s"}, and only ${sat} item(s) describe a satisfied customer who did not return.`, basis: "Absence in reviews is not absence in life: people rarely post about a need they never noticed. This is exactly what interviews must test." });
  const rep = c.filter((r) => r.repeat_status === "completed_repeat");
  out.push({ title: "Repeat users exist, and they still complain", body: `<strong>${rep.length}</strong> core items come from people who say they used UC repeatedly; ${rep.filter((r) => r.sentiment === "negative").length} of them are negative, mostly about declining consistency.`, basis: "Explicit statements only. Silence is never read as non-return." });
  return out;
}

// ------------------------------------------------ evidence explorer
const F = { q: "", platform: "", category: "", theme: "", repeat: "", sentiment: "", kind: "", etype: "", city: "", from: "", to: "", core: "core", ids: null };
V.evidence = () => {
  const all = [...D.evidence, ...D.session];
  const opt = (name, vals, lab = human) => `<div><label for="f-${name}">${name}</label><select id="f-${name}" data-f="${name}"><option value="">All</option>${vals.map((v) => `<option value="${esc(v)}" ${F[name] === v ? "selected" : ""}>${esc(lab(v))}</option>`).join("")}</select></div>`;
  const uniq = (f) => [...new Set(all.flatMap((r) => [].concat(f(r) ?? [])))].filter(Boolean).sort();
  return `<h1>Evidence explorer</h1>
  <p class="lede">Every item, its source, and the AI's labels. The highlighted text is the AI's supporting quote, shown only when code confirmed it is an exact excerpt.</p>
  <div class="filters">
    <div><label for="f-q">Search text</label><input id="f-q" data-f="q" type="search" value="${esc(F.q)}" placeholder="e.g. same professional"></div>
    ${opt("core", ["core", "all"], (v) => (v === "core" ? "Core set only" : "Everything"))}
    ${opt("platform", uniq((r) => r.platform))}${opt("category", uniq((r) => r.category))}${opt("theme", uniq((r) => themesOf(r)), tl)}
    ${opt("repeat", D.taxonomy.repeat_status)}${opt("sentiment", D.taxonomy.sentiment)}${opt("kind", ["verbatim", "paraphrase"])}${opt("etype", D.taxonomy.evidence_type)}${opt("city", uniq((r) => r.city_display))}
    <div><label for="f-from">From</label><input id="f-from" data-f="from" type="month" value="${esc(F.from)}"></div><div><label for="f-to">To</label><input id="f-to" data-f="to" type="month" value="${esc(F.to)}"></div>
    <div><button data-act="clear-filters">Clear</button></div>
  </div>
  <div id="ev-list"></div>`;
};
function filtered() {
  const all = [...D.evidence, ...D.session];
  return all.filter((r) => (F.ids ? F.ids.includes(r.evidence_id) : true)
    && (F.core !== "core" || r.core || r.session)
    && (!F.q || r.raw_text.toLowerCase().includes(F.q.toLowerCase()))
    && (!F.platform || r.platform === F.platform) && (!F.category || r.category === F.category) && (!F.theme || themesOf(r).includes(F.theme))
    && (!F.repeat || r.repeat_status === F.repeat) && (!F.sentiment || r.sentiment === F.sentiment) && (!F.kind || r.text_kind === F.kind)
    && (!F.etype || r.evidence_type === F.etype) && (!F.city || r.city_display === F.city)
    && (!F.from || (r.published_at && r.published_at.slice(0, 7) >= F.from)) && (!F.to || (r.published_at && r.published_at.slice(0, 7) <= F.to)));
}
function renderEvList() {
  const el = $("#ev-list"); if (!el) return;
  const rows = filtered();
  el.innerHTML = `<p class="muted"><strong>${rows.length}</strong> of ${D.evidence.length + D.session.length} items${F.ids ? ` · showing a linked set <button data-act="clear-ids">show all</button>` : ""}${rows.length ? ` · <button data-act="export-filtered">Download these as CSV</button>` : ""}</p>
    ${rows.length ? rows.slice(0, 200).map((r) => evCard(r)).join("") + (rows.length > 200 ? `<p class="muted">Showing the first 200. Narrow the filters to see the rest.</p>` : "") : `<p class="card">No items match these filters.</p>`}`;
}
function showEvidence(ids, extra = {}) { Object.assign(F, { q: "", platform: "", category: "", theme: "", repeat: "", sentiment: "", kind: "", etype: "", city: "", from: "", to: "", core: "all", ids }, extra); location.hash = "#evidence"; }

// ------------------------------------------------ journey
V.journey = () => {
  const c = core(), stages = [
    ["service_completion", "Service completed", "What customers say when the job ends"],
    ["post_service", "After the service", "Follow-up, faults, warranty, relationship with the pro"],
    ["need_recognition", "Next need appears", "How they notice another need"],
    ["consideration", "Choosing who to call", "UC vs local provider, neighbours, other apps"],
    ["booking", "Booking", "Slots, cancellations, no-shows"],
    ["service_delivery", "Service delivery", "Quality, conduct, damage"],
    ["support", "Support and resolution", "Complaints, refunds"],
  ];
  const by = count(c, (r) => r.journey_stage);
  const surv = (re) => D.survey?.questions.find((q) => re.test(q.question));
  const next = surv(/what happened the next time/i), who = surv(/who actually did the work/i), rel = surv(/relationship with the professional/i), need = surv(/did your household need another home service/i);
  const sv = (q) => (q ? bars(sorted(q.counts).map(([k, v]) => [k, v]), { denom: q.n_answered, unit: "respondents" }) : "<p class='muted'>Not in survey</p>");
  return `<h1>The journey to the next booking</h1>
  <p class="lede">Where along the journey public feedback speaks, and where it is silent. Stages with little evidence are <strong>gaps</strong>, not small problems. These counts are evidence volume, not a measured funnel.</p>
  <div class="journey">${stages.map(([id, name, d]) => { const items = c.filter((r) => r.journey_stage === id); const th = sorted(count(items, (r) => themesOf(r))).slice(0, 3);
    return `<div class="stage ${items.length < 8 ? "gap" : ""}"><h4>${esc(name)}</h4><div class="small muted">${esc(d)}</div><div class="num score">${items.length}</div><div class="small">${items.length < 8 ? `<span class="pill warn">evidence gap</span>` : ""}${th.map(([k, v]) => `<div>${esc(tl(k))} · ${v}</div>`).join("")}</div>${items.length ? `<button class="link small" data-act="ids" data-ids="${items.map((r) => r.evidence_id).join(",")}">See items</button>` : ""}</div>`; }).join("")}</div>
  <p class="small muted">${by.unknown || 0} core items could not be placed on a stage.</p>
  <h2>What the survey adds about the gaps</h2>
  <p class="muted">From the researcher's own screening survey (${D.survey?.n_responses ?? "?"} people, a small self-reported convenience sample, mostly Bengaluru and cleaning). Use it for direction, not prevalence.</p>
  <div class="grid g2">
    <div class="card"><h3>In the 90 days after the booking, did another need come up?</h3>${sv(need)}</div>
    <div class="card"><h3>What happened at the next need?</h3>${sv(next)}</div>
    <div class="card"><h3>Who actually did the most recent other job?</h3>${sv(who)}</div>
    <div class="card"><h3>What happened with the professional afterwards?</h3>${sv(rel)}</div>
  </div>`;
};

// ------------------------------------------------ segments
V.segments = () => {
  const c = core();
  const groups = { "Came back / will": c.filter((r) => RET_POS.includes(r.repeat_status)), "Stopped / won't": c.filter((r) => RET_NEG.includes(r.repeat_status)), "Can't tell": c.filter((r) => r.repeat_status === "unknown") };
  const themes = [...new Set(c.flatMap(themesOf))];
  const rows = themes.map((t) => [tl(t), ...Object.values(groups).map((g) => { const k = g.filter((r) => themesOf(r).includes(t)).length; return g.length ? `${k}/${g.length} (${pct(k, g.length)}%)` : "n/a"; })]).sort((a, b) => parseInt(b[3]) - parseInt(a[3]));
  const cats = sorted(count(c, (r) => r.category)).filter(([, v]) => v >= 5).map(([k]) => k);
  const catRows = cats.map((cat) => { const g = c.filter((r) => r.category === cat); return [human(cat), g.length, ...["trust_inconsistency", "availability_cancellation", "support_resolution", "price_perception", "emergent:property_damage", "convenience_value"].map((t) => { const k = g.filter((r) => themesOf(r).includes(t)).length; return `${k} (${pct(k, g.length)}%)`; })]; });
  const sat = D.stats.satisfied_non_returners;
  const rq = D.survey?.questions.filter((q) => q.by_return_status) || [];
  return `<h1>Who's different?</h1>
  <p class="lede">Returning and non-returning customers compared in their own words. Only <strong>${c.length - groups["Can't tell"].length}</strong> of ${c.length} core items say anything explicit about coming back, so these comparisons are thin. The denominators are shown on purpose.</p>
  <h2>Themes by return status</h2>
  ${table(["Theme", ...Object.keys(groups).map((k) => `${k} (n=${groups[k].length})`)], rows.map((r) => r.map(esc)))}
  <h2>Categories with at least 5 items</h2>
  ${table(["Category", "n", "Trust / quality", "Slots / cancellations", "Support", "Price (out of scope)", "Property damage", "Convenience praised"], catRows.map((r) => r.map(esc)))}
  <p class="small muted">City is known for ${D.stats.city_known} items from the text, plus ${D.stats.city_from_metadata} from source tags. Household type is known for ${D.stats.household_known} and acquisition channel for ${D.stats.channel_known}. That is too sparse to compare in public data, so it goes to interviews and the survey.</p>
  <h2>Satisfied but did not return</h2>
  ${sat.length ? sat.map((id) => evCard(D.byId[id])).join("") : `<p class="card">No public item in the core set describes a satisfied customer who explicitly stopped booking. This is the silent-churn blind spot. Recruit these customers for interviews.</p>`}
  <h2>Survey: answers split by 90-day return</h2>
  <p class="muted small">Self-reported, n=${D.survey?.n_responses}. Groups are tiny, so read this for direction only.</p>
  ${rq.map((q) => `<details class="card"><summary>${esc(q.question)}</summary>${table(["Return status", "Answers"], Object.entries(q.by_return_status).map(([k, v]) => [esc(k), esc(sorted(v).map(([a, n]) => `${a}: ${n}`).join("; "))]))}</details>`).join("")}`;
};

// ------------------------------------------------ opportunities
const LOCAL_KEY = "ucde-opp-ratings-v1";
const W0 = () => ({ ...D.opportunities.weights });
let W = null, R = null;
function oppState() {
  if (!W) { const saved = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null"); W = saved?.w || W0(); R = saved?.r || Object.fromEntries(D.opportunities.items.map((o) => [o.id, { ...o.ratings }])); D.opportunities.items.forEach((o) => (R[o.id].evidence_strength = o.ratings.evidence_strength)); }
}
V.opportunities = () => {
  oppState();
  const dims = ["retention_relevance", "customer_value", "customer_control", "feasibility"];
  const items = D.opportunities.items.map((o) => ({ ...o, ws: weightedScore(R[o.id], W), wsEq: weightedScore(R[o.id], Object.fromEntries(Object.keys(W).map((k) => [k, 0.2]))) }));
  const live = items.filter((o) => !o.rejected).sort((a, b) => (b.ws.score ?? -1) - (a.ws.score ?? -1));
  const rankEq = [...live].sort((a, b) => (b.wsEq.score ?? -1) - (a.wsEq.score ?? -1)).map((o) => o.id);
  const sel = (o, d) => `<select aria-label="${d} for ${o.id}" data-rate="${o.id}" data-dim="${d}"><option value="">unscored</option>${[1, 2, 3, 4, 5].map((v) => `<option ${R[o.id][d] === v ? "selected" : ""}>${v}</option>`).join("")}</select>`;
  return `<h1>Opportunity matrix</h1>
  <p class="lede">Each opportunity is a hypothesis with its supporting and contradicting evidence. <strong>Evidence strength</strong> is computed by code. The other four dimensions are your judgement. Rate them, and the score recomputes. Unscored dimensions stay unscored, so no false precision gets added.</p>
  <details class="card"><summary>Weights and scoring anchors</summary>
    ${Object.keys(W).map((k) => `<div class="slider"><label for="w-${k}">${human(k)}</label><input id="w-${k}" type="range" min="0" max="0.6" step="0.05" value="${W[k]}" data-w="${k}"><span>${Math.round(W[k] * 100)}%</span></div>`).join("")}
    <p class="small muted">Weights sum to ${Math.round(Object.values(W).reduce((a, b) => a + b, 0) * 100)}%. Score = sum of weight × rating ÷ 5, over scored dimensions only. <button data-act="reset-weights">Reset to 30/25/20/15/10</button></p>
    ${table(["Dimension", "Anchor"], Object.entries(D.opportunities.anchors).map(([k, v]) => [esc(human(k)), esc(v)]))}
  </details>
  <div class="tablewrap"><table><thead><tr><th>#</th><th>Opportunity (hypothesis)</th><th>Support n/N</th><th>Counter</th><th>Sources</th><th>Evidence strength</th>${dims.map((d) => `<th>${human(d)}</th>`).join("")}<th>Score</th><th>Rank at equal weights</th></tr></thead><tbody>
  ${live.map((o, i) => `<tr><td>${i + 1}</td><td><strong>${o.id}</strong> ${esc(o.hypothesis)}<div class="small muted">${esc(human(o.journey_stage))} · ${esc(o.retention_mechanism)}${o.constraint_note ? `<br><span class="pill warn">${esc(o.constraint_note)}</span>` : ""}${o.emergent ? `<span class="pill ai">emergent from data</span>` : ""}</div>
    <button class="link small" data-act="ids" data-ids="${o.supporting_ids.join(",")}">supporting</button> · <button class="link small" data-act="ids" data-ids="${o.counter_ids.join(",")}">counter</button></td>
    <td>${o.n_support}/${o.n_eligible}</td><td>${o.counter_ids.length}</td><td data-tip="${esc(sorted(o.source_diversity).map(([k, v]) => `${k}: ${v}`).join(", "))}">${Object.keys(o.source_diversity).length}</td>
    <td data-tip="${esc(JSON.stringify(o.evidence_detail))}">${o.ratings.evidence_strength ?? "none"}</td>${dims.map((d) => `<td>${sel(o, d)}</td>`).join("")}
    <td class="score">${o.ws.score ?? "none"}${o.ws.complete ? "" : `<div class="small muted">${o.ws.scored.length}/5 scored</div>`}</td><td>${rankEq.indexOf(o.id) + 1}</td></tr>`).join("")}
  </tbody></table></div>
  <h2>Rejected by the case constraints</h2>
  ${items.filter((o) => o.rejected).map((o) => `<div class="card"><strong>${o.id}</strong> ${esc(o.hypothesis)} <span class="pill">${o.n_support}/${o.n_eligible} items</span><p class="small">${esc(o.rejected)}</p></div>`).join("")}
  <p class="small muted">Ratings are stored only in this browser. Use Export to save them into the slide summary. Scores rank hypotheses for research. They are not predicted uplift.</p>`;
};

// ------------------------------------------------ assistant
const DEMO = ["Why do satisfied customers not book again?", "What triggers the next home-service need?", "Why do customers use a local provider instead?", "How do AC servicing and cleaning differ?", "Which unmet needs recur, and what contradicts the leading hypothesis?"];
let embIndex = null, bm25 = null;
async function retrieve(q, k = 10) {
  const pool = [...D.evidence.filter((r) => r.ai_labelled), ...D.session];
  if (!bm25 || bm25.n !== pool.length) { const f = bm25Index(pool.map((r) => `${r.raw_text} ${themesOf(r).map(tl).join(" ")} ${(r.alternatives || []).join(" ")} ${(r.barriers || []).join(" ")} ${(r.unmet_needs || []).join(" ")} ${r.category}`)); bm25 = { f, n: pool.length }; }
  const lex = bm25.f(q); const mx = Math.max(1e-6, ...lex);
  let sem = null, mode = "keyword (BM25)";
  try {
    if (!embIndex || embIndex.n !== pool.length) { const vecs = await AI.embed(pool.map((r) => r.raw_text.slice(0, 500))); embIndex = { vecs, n: pool.length }; }
    const [qv] = await AI.embed([q]); sem = embIndex.vecs.map((v) => cosine(v, qv)); mode = "hybrid (embeddings + BM25)";
  } catch { /* embeddings unavailable: keyword only, stated in UI */ }
  const scored = pool.map((r, i) => ({ r, s: 0.5 * (lex[i] / mx) + (sem ? 0.5 * sem[i] : 0) })).sort((a, b) => b.s - a.s);
  return { items: scored.slice(0, k).map((x) => x.r), mode };
}
function statsFor(items) {
  const c = core();
  return { core_items: c.length, retrieved: items.length, retrieved_themes: Object.fromEntries(sorted(count(items, themesOf)).map(([k, v]) => [tl(k), v])),
    retrieved_repeat_status: count(items, (r) => r.repeat_status), core_theme_counts: Object.fromEntries(sorted(D.stats.any_theme).slice(0, 10).map(([k, v]) => [tl(k), v])),
    core_repeat_status: D.stats.repeat_status, core_sentiment: D.stats.sentiment, note: "public feedback, negativity-skewed; counts are items not customers" };
}
V.assistant = () => `<h1>Ask the Discovery Engine</h1>
  <p class="lede">Questions are answered from the evidence base only. The engine retrieves the most relevant items, then an LLM running <strong>inside your browser</strong> writes an answer that must cite evidence IDs. Code then checks the citations, quotes and numbers.</p>
  <div class="card">
    <label for="q">Your question</label><textarea id="q" placeholder="Ask about behaviour, triggers, alternatives, segments…"></textarea>
    <div class="filters">${DEMO.map((d) => `<button data-act="demo" data-q="${esc(d)}">${esc(d)}</button>`).join("")}</div>
    <div class="filters">
      <div><label for="llm-model">Answer mode</label><select id="llm-model"><option value="evidence">Evidence only (no generative AI, works everywhere)</option>${AI.MODELS.llmOptions.map((m) => `<option value="${m.id}" ${AI.hasWebGPU() ? "" : "disabled"}>${esc(m.label)}${AI.hasWebGPU() ? "" : " (needs WebGPU)"}</option>`).join("")}</select></div>
      <div><button class="primary" data-act="ask">Ask</button></div>
    </div>
    ${AI.hasWebGPU() ? "" : `<p class="small muted">This browser has no WebGPU, so only evidence-only answers are possible here. Desktop Chrome or Edge can run the in-browser LLM.</p>`}
  </div>
  <div id="answer"></div>`;
async function ask() {
  const q = $("#q").value.trim(), mode = $("#llm-model").value, out = $("#answer");
  if (q.length < 3) { out.innerHTML = `<p class="card">Type a question first.</p>`; return; }
  out.innerHTML = `<p class="card">Retrieving evidence…</p>`;
  const { items, mode: rmode } = await retrieve(q, 10);
  const st = statsFor(items);
  const evHTML = `<h3>Retrieved evidence (${items.length}, ${rmode})</h3>${items.map((r) => evCard(r)).join("")}`;
  if (mode === "evidence") {
    const th = sorted(count(items, themesOf)).slice(0, 5);
    out.innerHTML = `<div class="card"><span class="pill">evidence-only mode: no generative AI</span><p>The ${items.length} items most related to your question cluster around: ${th.map(([k, v]) => `<strong>${esc(tl(k))}</strong> (${v})`).join(", ")}. Read the excerpts below. Counts cover the retrieved items only.</p><p class="small muted">Limitations: keyword and embedding retrieval can miss relevant items; public feedback skews negative; silent churners are absent.</p></div>${evHTML}`;
    return;
  }
  try {
    out.innerHTML = `<p class="card">Loading the in-browser LLM. The first time takes a few minutes; after that it is cached…</p>${evHTML}`;
    await AI.loadLLM(mode);
    out.innerHTML = `<p class="card">Writing a grounded answer…</p>${evHTML}`;
    const a = await AI.answerLLM(q, items, st);
    const chk = AI.checkAnswer(a.text, items, st);
    const body = esc(a.text).replace(/\[(E[0-9A-F]{8})\]/g, (m, id) => `<a href="#ev-${id}" class="cite">[${id}]</a>`);
    out.innerHTML = `<div class="card"><span class="pill ai">AI answer · ${esc(a.model)} · ${esc(a.prompt_version)} · live, in this browser</span><div class="answer">${body}</div>
      <h3>Automatic checks</h3><ul class="small">
        <li>${chk.uncited ? `<span class="pill bad">no citations</span> The answer cites no evidence, so treat it as unsupported.` : `<span class="pill good">${chk.cited.length} evidence IDs cited</span>`}</li>
        <li>${chk.badCites.length ? `<span class="pill bad">invented IDs</span> ${esc(chk.badCites.join(", "))} were not in the retrieved evidence.` : `<span class="pill good">all cited IDs were retrieved</span>`}</li>
        <li>${chk.badQuotes.length ? `<span class="pill bad">${chk.badQuotes.length} quote(s) not found in the evidence</span> ${chk.badQuotes.map((q) => `“${esc(q)}”`).join("; ")}` : `<span class="pill good">quoted text verified or none quoted</span>`}</li>
        <li>${chk.badNums.length ? `<span class="pill warn">numbers not in the supplied stats: ${esc(chk.badNums.join(", "))}</span>` : `<span class="pill good">every number traces to supplied stats or evidence</span>`}</li></ul>
      <details><summary>Stats given to the model</summary><pre class="small">${esc(JSON.stringify(st, null, 1))}</pre></details></div>${evHTML}`;
  } catch (e) {
    out.innerHTML = `<div class="card"><span class="pill bad">LLM unavailable</span> ${esc(e.message)}<p>Switch to evidence-only mode, or retry.</p></div>${evHTML}`;
  }
}

// ------------------------------------------------ AI lab (ingest + live analysis)
let staged = [];
V.lab = () => `<h1>AI lab: analyse new feedback live</h1>
  <p class="lede">Paste one review or upload a CSV, XLSX or JSON file. Files are read <strong>in your browser only</strong>: nothing is uploaded or saved to the public site. Results are marked <span class="pill ai">live</span>, separate from the pre-computed dataset.</p>
  <div class="grid g2">
    <div class="card"><h3>1. Add feedback</h3>
      <label for="one">Single review</label><textarea id="one" placeholder="Paste a customer review…"></textarea>
      <div class="filters"><button data-act="stage-one">Add review</button></div>
      <label for="file">Or a file (CSV, XLSX, JSON)</label><input id="file" type="file" accept=".csv,.xlsx,.xls,.json">
      <div id="mapping"></div></div>
    <div class="card"><h3>2. Choose the AI</h3>
      <div class="filters"><div><label for="lab-model">Model</label><select id="lab-model"><option value="zeroshot">Zero-shot classifier (CPU, about 90 MB, any modern browser)</option>${AI.MODELS.llmOptions.map((m) => `<option value="${m.id}" ${AI.hasWebGPU() ? "" : "disabled"}>${esc(m.label)}${AI.hasWebGPU() ? "" : " (needs WebGPU)"}</option>`).join("")}</select></div></div>
      <p class="small muted">The zero-shot model scores themes, sentiment and repeat status and picks the best-matching sentence as the quote. The LLM fills the full schema using the <a href="prompts/classify_v1.md">same prompt</a> as the batch run. Both outputs go through the same schema and quote checks.</p>
      <button class="primary" data-act="run-lab">Analyse staged items</button></div>
  </div>
  <div id="staged"></div><div id="lab-out"></div>`;
const ALIASES = { text: ["text", "review", "content", "comment", "feedback", "body", "raw_text", "raw text", "response", "summary (paraphrased)"], date: ["published_at", "date", "at", "created_at", "timestamp"], rating: ["rating", "score", "stars", "rating (1-5)"], url: ["url", "link", "source_url"], platform: ["platform", "source"] };
function guess(cols, names) { const low = cols.map((c) => c.toLowerCase().trim()); for (const n of names) { const i = low.indexOf(n); if (i >= 0) return cols[i]; } return ""; }
async function readFile(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext === "json") { const j = JSON.parse(await file.text()); return Array.isArray(j) ? j : j.items || j.data || []; }
  if (ext === "csv") { const Papa = (await import("https://cdn.jsdelivr.net/npm/papaparse@5.5.3/+esm")).default; return Papa.parse(await file.text(), { header: true, skipEmptyLines: true }).data; }
  const XLSX = await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm"); const wb = XLSX.read(await file.arrayBuffer());
  const sheet = wb.SheetNames.find((n) => /raw|data|review/i.test(n)) || wb.SheetNames[0]; return XLSX.utils.sheet_to_json(wb.Sheets[sheet], { defval: "" });
}
function renderMapping(rows) {
  const cols = Object.keys(rows[0] || {});
  const sel = (k) => `<div><label for="map-${k}">${k}</label><select id="map-${k}"><option value="">(none)</option>${cols.map((c) => `<option ${guess(cols, ALIASES[k]) === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>`;
  $("#mapping").innerHTML = `<p class="small">${rows.length} rows · ${cols.length} columns. Map the columns:</p><div class="filters">${Object.keys(ALIASES).map(sel).join("")}</div>
    ${table(cols.slice(0, 6).map(esc), rows.slice(0, 3).map((r) => cols.slice(0, 6).map((c) => esc(String(r[c]).slice(0, 80)))))}<button data-act="stage-file">Validate and add rows</button>`;
  $("#mapping").rows = rows;
}
function stage(records) {
  const existing = new Set([...D.evidence, ...D.session, ...staged].map((r) => r.raw_text.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const rejected = [];
  for (const [i, r] of records.entries()) {
    const t = String(r.text || "").trim();
    if (t.length < 15) { rejected.push([i + 1, "text missing or under 15 characters"]); continue; }
    if (t.length > 4000) { rejected.push([i + 1, "text over 4,000 characters"]); continue; }
    const key = t.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (existing.has(key)) { rejected.push([i + 1, "duplicate of an existing item"]); continue; }
    existing.add(key);
    staged.push({ evidence_id: "L" + (staged.length + D.session.length + 1).toString().padStart(4, "0"), raw_text: t.replace(/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, "[phone]").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]"),
      published_at: r.date ? String(r.date).slice(0, 10) : null, rating: r.rating || null, source_url: /^https?:\/\//.test(r.url || "") ? r.url : null, platform: r.platform || "uploaded", text_kind: "verbatim", session: true });
  }
  $("#staged").innerHTML = `<div class="card"><strong>${staged.length}</strong> item(s) staged.${rejected.length ? ` ${rejected.length} rejected: ${table(["Row", "Reason"], rejected.slice(0, 20).map(([a, b]) => [a, esc(b)]))}` : ""}</div>`;
}
async function runLab() {
  const out = $("#lab-out"), model = $("#lab-model").value;
  if (!staged.length) { out.innerHTML = `<p class="card">Add at least one review first.</p>`; return; }
  const items = staged.splice(0, 50); $("#staged").innerHTML = "";
  out.innerHTML = `<p class="card">Loading model and analysing ${items.length} item(s)…</p>`;
  try { if (model === "zeroshot") await AI.loadNLI(); else await AI.loadLLM(model); }
  catch (e) { out.innerHTML = `<div class="card"><span class="pill bad">Model failed to load</span> ${esc(e.message)} <p>Nothing was classified. The pre-computed dataset is unaffected.</p></div>`; staged.unshift(...items); return; }
  const res = [];
  for (const [i, it] of items.entries()) {
    out.innerHTML = `<p class="card">Analysing ${i + 1} of ${items.length}…</p>`;
    try { const lab = model === "zeroshot" ? await AI.classifyZeroShot(it.raw_text, D.taxonomy) : await AI.classifyLLM(it.raw_text, D.taxonomy, it); res.push({ ...it, ...lab, ai_labelled: true, core: false, live: true, run_at: new Date().toISOString() }); }
    catch (e) { res.push({ ...it, error: e.message, raw: e.raw }); }
  }
  D.session.push(...res.filter((r) => !r.error)); bm25 = null; embIndex = null;
  out.innerHTML = `<h2>Live results</h2>${res.map((r) => r.error ? `<div class="card"><span class="pill bad">failed</span> ${esc(r.evidence_id)}: ${esc(r.error)}${r.raw ? `<details><summary>raw model output</summary><pre>${esc(r.raw)}</pre></details>` : ""}</div>` : `
    <div class="card"><span class="pill ai">live · ${esc(r.model_version)}</span>${r.quote_verified ? `<span class="pill good">quote verified</span>` : `<span class="pill bad">quote not verified</span>`}${r.problems.length ? `<span class="pill warn">${r.problems.length} schema issue(s)</span>` : ""}${evCard(r)}
    ${r.problems.length ? `<p class="small">${esc(r.problems.join("; "))}</p>` : ""}${r.scores ? `<details><summary>Model scores</summary><pre class="small">${esc(JSON.stringify(r.scores, null, 1))}</pre></details>` : ""}
    <details><summary>Full JSON</summary><pre class="small">${esc(JSON.stringify(r, null, 1))}</pre></details></div>`).join("")}
    <p><button data-act="export-session">Download live results (CSV)</button> <button data-act="export-session-json">JSON</button> · They also appear in the Evidence explorer and the assistant for this session only.</p>`;
}

// ------------------------------------------------ validation (golden set)
const GKEY = "ucde-golden-v1";
const gload = () => JSON.parse(localStorage.getItem(GKEY) || '{"labels":{},"frozen":false}');
const gsave = (g) => localStorage.setItem(GKEY, JSON.stringify(g));
function goldenRows(humanLabels) {
  return D.golden_set.items.map((g) => { const h = humanLabels[g.item_id] || {}, a = D.byId[g.evidence_id] || {}; return { g, h, a }; });
}
function goldenMetrics(humanLabels) {
  const rows = goldenRows(humanLabels).filter((x) => x.h.repeat_status);
  if (!rows.length) return null;
  const single = Object.fromEntries(["repeat_status", "primary_theme", "sentiment"].map((f) => [f, agreement(rows.map(({ h, a }) => ({ human: h[f], ai: a[f] })))]));
  const multi = { secondary_themes: microF1(rows.map(({ h, a }) => ({ human: h.secondary_themes, ai: a.secondary_themes }))), alternatives: microF1(rows.map(({ h, a }) => ({ human: h.alternatives, ai: a.alternatives }))) };
  const allMatch = rows.filter(({ h, a }) => ["repeat_status", "primary_theme", "sentiment"].every((f) => h[f] === a[f])).length;
  return { n: rows.length, single, multi, allMatch, ci: Object.fromEntries(Object.entries(single).map(([f, s]) => [f, wilson(s.matched, s.evaluated)])) };
}
function goldenSummary() {
  const src = D.golden_human?.labels || (gload().frozen ? gload().labels : null);
  const m = src && goldenMetrics(src); if (!m) return null;
  const tot = Object.values(m.single).reduce((a, s) => [a[0] + s.matched, a[1] + s.evaluated], [0, 0]);
  return { headline: `${pct(tot[0], tot[1])}%`, m };
}
V.validation = () => {
  const g = gload(), gs = D.golden_set, published = D.golden_human;
  const opt = (name, vals, cur, multi = false) => multi
    ? `<fieldset class="small"><legend>${name}</legend>${vals.map((v) => `<label><input type="checkbox" data-g="${name}" value="${v}" ${(cur || []).includes(v) ? "checked" : ""} ${g.frozen ? "disabled" : ""}> ${esc(human(v))}</label> `).join("")}</fieldset>`
    : `<label class="small">${name} <select data-g="${name}" ${g.frozen ? "disabled" : ""}><option value="">choose</option>${vals.map((v) => `<option value="${v}" ${cur === v ? "selected" : ""}>${esc(name.includes("theme") ? tl(v) : human(v))}</option>`).join("")}</select></label>`;
  const done = Object.values(g.labels).filter((l) => l.repeat_status && l.primary_theme && l.sentiment).length;
  const metricsSrc = published ? published.labels : g.frozen ? g.labels : null;
  const m = metricsSrc && goldenMetrics(metricsSrc);
  const themeIds = D.taxonomy.themes.map((t) => t.id);
  return `<h1>Validation: does the AI agree with a human?</h1>
  <p class="lede">${gs.items.length} real items were picked by documented rules (seed ${gs.seed}): ${esc(sorted(count(gs.items, (x) => x.selection_reason)).map(([k, v]) => `${k} ${v}`).join(", "))}. A human labels them <strong>blind</strong>, labels are frozen, and only then are the AI labels revealed and compared.</p>
  <div class="callout warn">${esc(gs.protocol)}</div>
  ${published ? `<div class="callout">Published human labels: by ${esc(published.labeller_role || "researcher")}, frozen ${esc(published.frozen_at)}.</div>` : ""}
  ${m ? goldenReport(m, metricsSrc) : `<h2>Label the golden set (${done}/${gs.items.length} done)</h2>
    <p class="small muted">Your labels are saved in this browser as you go. When all are done, press <strong>Freeze</strong>. After that they cannot be edited, then the comparison appears. Export the frozen file and commit it as <code>data/golden_human_labels.json</code> to publish it.</p>
    ${gs.items.map((it) => { const cur = g.labels[it.item_id] || {}; return `<div class="card" data-item="${it.item_id}"><div class="meta small"><strong>${it.item_id}</strong> · ${esc(human(it.platform))} · ${it.text_kind === "paraphrase" ? "researcher paraphrase" : "customer's words"} ${it.source_url ? `· <a href="${esc(it.source_url)}" target="_blank" rel="noopener noreferrer">source</a>` : ""}</div><p class="quote">${esc(it.text)}</p>
      <div class="filters">${opt("repeat_status", D.taxonomy.repeat_status, cur.repeat_status)}${opt("primary_theme", themeIds, cur.primary_theme)}${opt("sentiment", D.taxonomy.sentiment, cur.sentiment)}</div>
      ${opt("secondary_themes", themeIds, cur.secondary_themes, true)}${opt("alternatives", D.taxonomy.alternatives, cur.alternatives, true)}
      <label class="small">Evidence quote you would use (optional)<input data-g="evidence_quote" value="${esc(cur.evidence_quote || "")}" style="width:100%" ${g.frozen ? "disabled" : ""}></label></div>`; }).join("")}
    <p><button class="primary" data-act="freeze" ${done < gs.items.length ? "disabled" : ""}>Freeze my labels and reveal AI</button> <button data-act="golden-template">Download blank labelling sheet (CSV)</button> <button data-act="golden-reset">Clear my labels</button></p>`}
  <h2>Correction log</h2>
  ${D.corrections?.length ? table(["ID", "Evidence", "Original AI", "Human correction", "Reason", "Error type", "Workflow change", "Retest"], D.corrections.map((c) => [c.correction_id, c.evidence_id, esc(JSON.stringify(c.original_ai_output)), esc(JSON.stringify(c.human_correction)), esc(c.reason), esc(c.error_type), esc(c.prompt_or_workflow_change), esc(c.retest_result || "")]))
    : `<p class="card">No human corrections recorded yet. They are added after the golden-set review (see <code>pipeline/processed/corrections.json</code>).</p>`}
  <h2>Automatic guardrail catches (run log)</h2>
  ${guardrailTable()}`;
};
function guardrailTable() {
  const rows = D.evidence.filter((r) => (r.label_problems || []).length);
  return rows.length ? `<p class="small muted">Code rejected these AI outputs before any human looked. The original AI value is kept in the label's problem list.</p>${table(["Evidence", "What the code caught"], rows.map((r) => [r.evidence_id, esc(r.label_problems.join("; "))]))}` : "<p class='muted'>None.</p>";
}
function goldenReport(m, labels) {
  const rows = goldenRows(labels).filter((x) => x.h.repeat_status);
  const f = (x) => (x === null ? "n/a" : (Math.round(x * 1000) / 10) + "%");
  return `<h2>Results: ${m.n} items</h2>
  ${table(["Field", "Agreement", "Matched / evaluated", "95% interval (Wilson)"], Object.entries(m.single).map(([k, s]) => [human(k), `<strong>${s.pct}%</strong>`, `${s.matched}/${s.evaluated}`, m.ci[k] ? `${Math.round(m.ci[k][0] * 100)}% to ${Math.round(m.ci[k][1] * 100)}%` : ""]))}
  ${table(["Multi-label field", "Exact set match", "Micro precision", "Micro recall", "Micro F1", "TP/FP/FN"], Object.entries(m.multi).map(([k, s]) => [human(k), `${s.exact_set_match}/${s.n}`, f(s.precision), f(s.recall), f(s.f1), `${s.tp}/${s.fp}/${s.fn}`]))}
  <p class="small muted">All three single-label fields match on ${m.allMatch}/${m.n} items. Empty sets count as a valid "none" label. With about 20 items the intervals are wide, so do not generalise this accuracy to the whole dataset.</p>
  <h3>Item by item</h3>
  ${table(["Item", "Text", "Human repeat / theme / sentiment", "AI repeat / theme / sentiment", "Disagreement"], rows.map(({ g, h, a }) => { const d = ["repeat_status", "primary_theme", "sentiment"].filter((k) => h[k] !== a[k]); return [g.item_id, esc(g.text.slice(0, 160)) + "…", esc(`${human(h.repeat_status)} / ${tl(h.primary_theme)} / ${h.sentiment}`), esc(`${human(a.repeat_status)} / ${tl(a.primary_theme)} / ${a.sentiment}`), d.length ? `<span class="pill bad">${esc(d.map(human).join(", "))}</span>` : `<span class="pill good">match</span>`]; }))}
  <p><button data-act="golden-export">Download comparison (CSV)</button> <button data-act="golden-json">Download frozen labels (JSON)</button></p>`;
}

// ------------------------------------------------ evidence log
V.log = () => {
  const cs = D.cleaning_stats || {}, runs = D.run_log || [];
  return `<h1>AI evidence log</h1>
  <p class="lede">How the evidence was gathered, processed, labelled and checked. The full write-up is in <a href="https://github.com/gangulapallavi/UC-Discovery-Engine-NL/blob/main/docs/EVIDENCE_LOG.md">docs/EVIDENCE_LOG.md</a>.</p>
  <h2>Source register</h2>
  ${table(["Source", "Platform(s)", "Raw", "Eligible", "Duplicates", "Other exclusions"], Object.entries(cs.per_source || {}).map(([k, v]) => [k, esc(Object.keys(D.stats.by_platform).join(", ")), v.raw_count || 0, v.eligible_count || 0, v.duplicate_count || 0, v.other_exclusions || 0]))}
  <p class="small">Window starts ${esc(cs.window_start)}. Exclusion reasons: ${esc(JSON.stringify(cs.exclusion_reasons))}. Items by platform: ${esc(sorted(D.stats.by_platform).map(([k, v]) => `${k} ${v}`).join(", "))}. Paraphrased vs verbatim: ${esc(JSON.stringify(D.stats.by_text_kind))}.</p>
  <p class="small">Not counted as customer feedback: ${D.business_context?.items?.length ?? 0} business-context rows (investor, news, aggregate stats). Excluded from the core set: ${esc(JSON.stringify(D.stats.excluded_from_core))}. Researcher survey: ${D.survey?.n_responses} responses, kept separate.</p>
  <h2>Models and prompts</h2>
  ${table(["Step", "Model", "Where it runs", "Prompt"], [
    ["Batch labelling (dataset)", esc([...new Set(runs.map((r) => r.model_version))].join("; ")), "Offline in a logged Claude Code session; outputs imported by scripts/classify.py", `<a href="prompts/classify_v1.md">classify-v1.0</a>`],
    ["Live labelling (LLM)", esc(AI.MODELS.llmOptions.map((m) => m.id).join(" / ")), "Visitor's browser via WebLLM (WebGPU)", `<a href="prompts/classify_v1.md">classify-v1.0</a>`],
    ["Live labelling (fallback)", esc(AI.MODELS.nli), "Visitor's browser via Transformers.js (CPU)", "zero-shot hypotheses in assets/ai.js"],
    ["Retrieval", esc(AI.MODELS.embed) + " + BM25", "Visitor's browser", "n/a"],
    ["Research assistant", esc(AI.MODELS.llmOptions.map((m) => m.id).join(" / ")), "Visitor's browser via WebLLM", `<a href="prompts/assistant_v1.md">assist-v1.0</a>`],
    ["Counts, filters, scores", "none (deterministic code)", "scripts/compute.py and assets/core.js", "n/a"]])}
  <h2>Run history</h2>
  ${table(["Run", "Backend", "Model", "Prompt", "Attempted", "OK", "Failed", "Schema problems", "Unverified quotes"], runs.map((r) => [r.run_id, r.backend, esc(r.model_version), r.prompt_version, r.n_attempted, r.n_ok, r.n_failed, r.n_schema_problems, r.n_quote_unverified]))}
  <h2>Taxonomy ${esc(D.taxonomy.taxonomy_version)}</h2>
  ${table(["Theme", "Starting hypothesis?", "Definition"], D.taxonomy.themes.map((t) => [esc(t.label), t.hypothesis ? "yes" : "no", esc(t.desc)]))}
  <p class="small">${esc((D.taxonomy.changelog || []).join(" "))} Emergent themes proposed by the AI: ${esc(sorted(D.stats.emergent).map(([k, v]) => `${k} (${v})`).join(", "))}.</p>
  <h2>Bias and limitations</h2>
  <ul>
    <li><strong>Negativity bias:</strong> ${pct(D.stats.sentiment.negative, D.stats.n_core)}% of core items are negative. Most come from complaint-heavy sites (Trustpilot, complaint forums). Theme counts describe complaints, not prevalence.</li>
    <li><strong>Silent churn:</strong> customers who quietly stop booking rarely post. Only ${D.stats.satisfied_non_returners.length} item(s) show a satisfied non-returner. This is why the next step is interviews with non-returners.</li>
    <li><strong>Paraphrases:</strong> ${D.stats.by_text_kind.paraphrase || 0} items are the researcher's paraphrases of public posts, not verbatim text. They are themed but marked, and quotes from them are not customer words.</li>
    <li><strong>Missing attributes:</strong> household type and acquisition channel are almost never stated. City is mostly Bengaluru where known.</li>
    <li><strong>Source concentration:</strong> ${esc(sorted(D.stats.by_platform).slice(0, 2).map(([k, v]) => `${k} ${pct(v, D.stats.n_items)}%`).join(", "))} of items.</li>
    <li><strong>Items, not people:</strong> counts are feedback items, and one person may post several times.</li>
    <li><strong>Coverage below target:</strong> ${D.stats.n_items} items against a 500 to 1,000 target. The Play Store, App Store and Reddit collectors are ready but were blocked by the build environment's network policy (see docs).</li>
  </ul>`;
};

// ------------------------------------------------ export
V.export = () => `<h1>Export</h1><p class="lede">Download the data and findings for analysis or slides. Text cells are protected against spreadsheet formula injection.</p>
  <div class="grid g3">
    <div class="card"><h3>Evidence (CSV)</h3><p class="small">All items with AI labels, flat.</p><button data-act="x-ev-csv">Download</button></div>
    <div class="card"><h3>Evidence (JSON)</h3><p class="small">Nested labels, provenance and problems.</p><button data-act="x-ev-json">Download</button></div>
    <div class="card"><h3>Opportunity register (CSV)</h3><p class="small">With your current ratings and weights.</p><button data-act="x-opp">Download</button></div>
    <div class="card"><h3>Statistics (JSON)</h3><p class="small">Every count shown on the site.</p><button data-act="x-stats">Download</button></div>
    <div class="card"><h3>Validation report</h3><p class="small">Golden-set comparison (after freezing).</p><button data-act="golden-export">Download</button></div>
    <div class="card"><h3>Slide-ready summary (Markdown)</h3><p class="small">One slide: inputs, AI checks, opportunities, validation, limits, link.</p><button data-act="x-slide">Download</button></div>
  </div>`;
const EV_COLS = ["evidence_id", "source_id", "platform", "source_url", "published_at", "rating", "text_kind", "raw_text", "core", "category", "city_display", "city_source", "journey_stage", "sentiment", "repeat_status", "primary_theme", "secondary_themes", "emergent_theme", "contradicts_themes", "need_trigger", "alternatives", "barriers", "unmet_needs", "expectations", "supporting_quote", "quote_verified", "interpretation", "evidence_type", "confidence", "needs_review", "model_version", "prompt_version", "validation_status"];
function slideSummary() {
  oppState();
  const s = D.stats, gs = goldenSummary();
  const opps = D.opportunities.items.filter((o) => !o.rejected).map((o) => ({ ...o, ws: weightedScore(R[o.id], W) })).sort((a, b) => (b.ws.score ?? -1) - (a.ws.score ?? -1) || b.n_support - a.n_support).slice(0, 3);
  return `# UC Discovery Engine: how it works and what it found

**Inputs:** ${s.n_items} public feedback items (${Object.keys(s.by_platform).length} platforms, ${Object.keys(s.by_month).filter((m) => m !== "undated")[0]} to ${Object.keys(s.by_month).filter((m) => m !== "undated").at(-1)}) → ${s.n_core} in the core set (India, core categories). Plus a ${D.survey?.n_responses}-person researcher survey and ${D.business_context?.items?.length ?? 0} business-context sources, kept separate.

**AI and checks:** structured extraction under versioned prompt classify-v1.0 → schema and taxonomy validation, explicit-only attributes, exact-quote verification (${s.n_quote_verified}/${s.n_core} verified) → deterministic counts and opportunity scoring.

**Top opportunities (prioritisation hypotheses, not measured uplift):**
${opps.map((o) => `- ${o.id}: ${o.hypothesis} (${o.n_support}/${o.n_eligible} items, ${Object.keys(o.source_diversity).length} sources, ${o.counter_ids.length} counter, evidence strength ${o.ratings.evidence_strength ?? "none"}/5${o.ws.score !== null ? `, score ${o.ws.score}` : ""})`).join("\n")}

**Validation:** ${gs ? `human vs AI agreement ${gs.headline} on ${gs.m.n} blind golden-set items` : "golden set pending blind human labels"}.

**Limits:** ${pct(s.sentiment.negative, s.n_core)}% negative (complaint-skewed), silent churners absent, ${s.by_text_kind.paraphrase || 0} paraphrased items, attributes sparse. Public reviews cannot estimate the 90-day rate.

**Engine:** https://gangulapallavi.github.io/UC-Discovery-Engine-NL/
`;
}

// ---------------------------------------------------------------- router + events
function route() {
  const id = (location.hash.slice(1) || "overview").split("?")[0];
  const v = V[id] ? id : document.getElementById(id) ? null : "overview";
  if (!v) return;
  document.querySelectorAll("#nav a").forEach((a) => a.setAttribute("aria-current", a.getAttribute("href") === "#" + v ? "page" : "false"));
  try { view().innerHTML = V[v](); } catch (e) { view().innerHTML = `<div class="card"><span class="pill bad">This view failed to render</span> ${esc(e.message)}</div>`; console.error(e); }
  if (v === "evidence") renderEvList();
  window.scrollTo(0, 0); $("#main").focus({ preventScroll: true });
}
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.f) { F[t.dataset.f] = t.value; F.ids = null; renderEvList(); }
  if (t.dataset.w) { oppState(); W[t.dataset.w] = +t.value; localStorage.setItem(LOCAL_KEY, JSON.stringify({ w: W, r: R })); route(); }
});
document.addEventListener("change", async (e) => {
  const t = e.target;
  if (t.dataset.rate) { oppState(); R[t.dataset.rate][t.dataset.dim] = t.value ? +t.value : null; localStorage.setItem(LOCAL_KEY, JSON.stringify({ w: W, r: R })); route(); }
  if (t.dataset.g) {
    const g = gload(); if (g.frozen) return; const id = t.closest("[data-item]").dataset.item; g.labels[id] = g.labels[id] || {};
    if (t.type === "checkbox") g.labels[id][t.dataset.g] = [...t.closest("[data-item]").querySelectorAll(`input[data-g="${t.dataset.g}"]:checked`)].map((x) => x.value);
    else g.labels[id][t.dataset.g] = t.value;
    gsave(g); const done = Object.values(g.labels).filter((l) => l.repeat_status && l.primary_theme && l.sentiment).length; const b = $('[data-act="freeze"]'); if (b) b.disabled = done < D.golden_set.items.length;
  }
  if (t.id === "file" && t.files[0]) { try { const rows = await readFile(t.files[0]); if (!rows.length) throw new Error("no rows found"); renderMapping(rows); } catch (err) { $("#mapping").innerHTML = `<p class="card"><span class="pill bad">Could not read file</span> ${esc(err.message)}</p>`; } }
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const act = b.dataset.act;
  const acts = {
    ids: () => showEvidence(b.dataset.ids ? b.dataset.ids.split(",") : []),
    "clear-ids": () => { F.ids = null; renderEvList(); },
    "clear-filters": () => { Object.assign(F, { q: "", platform: "", category: "", theme: "", repeat: "", sentiment: "", kind: "", etype: "", city: "", from: "", to: "", core: "core", ids: null }); route(); },
    "export-filtered": () => download("evidence_filtered.csv", toCSV(filtered(), EV_COLS), "text/csv"),
    demo: () => { $("#q").value = b.dataset.q; },
    ask,
    "stage-one": () => { stage([{ text: $("#one").value }]); $("#one").value = ""; },
    "stage-file": () => { const rows = $("#mapping").rows, m = Object.fromEntries(Object.keys(ALIASES).map((k) => [k, $(`#map-${k}`).value])); if (!m.text) { $("#staged").innerHTML = `<p class="card"><span class="pill bad">Choose the text column</span></p>`; return; } stage(rows.map((r) => Object.fromEntries(Object.entries(m).map(([k, c]) => [k, c ? r[c] : null])))); },
    "run-lab": runLab,
    "export-session": () => download("live_results.csv", toCSV(D.session, EV_COLS), "text/csv"),
    "export-session-json": () => download("live_results.json", JSON.stringify(D.session, null, 1), "application/json"),
    freeze: () => { const g = gload(); g.frozen = true; g.frozen_at = new Date().toISOString(); gsave(g); route(); },
    "golden-reset": () => { if (gload().frozen) return; localStorage.removeItem(GKEY); route(); },
    "golden-template": () => download("golden_set_labelling.csv", toCSV(D.golden_set.items.map((g) => ({ ...g, human_repeat_status: "", human_primary_theme: "", human_secondary_themes: "", human_sentiment: "", human_alternatives: "", human_evidence_quote: "" })), ["item_id", "evidence_id", "source_url", "text", "human_repeat_status", "human_primary_theme", "human_secondary_themes", "human_sentiment", "human_alternatives", "human_evidence_quote"]), "text/csv"),
    "golden-json": () => { const g = gload(); download("golden_human_labels.json", JSON.stringify({ labeller_role: "researcher", frozen_at: g.frozen_at, taxonomy_version: D.golden_set.taxonomy_version, labels: g.labels }, null, 1), "application/json"); },
    "golden-export": () => { const src = D.golden_human?.labels || (gload().frozen ? gload().labels : null); if (!src) { view().insertAdjacentHTML("afterbegin", `<p class="card">Freeze golden-set labels first.</p>`); return; } download("golden_set_comparison.csv", toCSV(goldenRows(src).map(({ g, h, a }) => ({ item_id: g.item_id, evidence_id: g.evidence_id, source_url: g.source_url, text_excerpt: g.text.slice(0, 300), human_repeat_status: h.repeat_status, human_primary_theme: h.primary_theme, human_secondary_themes: h.secondary_themes, human_sentiment: h.sentiment, human_alternatives: h.alternatives, human_evidence_quote: h.evidence_quote, AI_repeat_status: a.repeat_status, AI_primary_theme: a.primary_theme, AI_secondary_themes: a.secondary_themes, AI_sentiment: a.sentiment, AI_alternatives: a.alternatives, AI_evidence_quote: a.supporting_quote, exact_match: ["repeat_status", "primary_theme", "sentiment"].every((f) => h[f] === a[f]), disagreement_type: ["repeat_status", "primary_theme", "sentiment"].filter((f) => h[f] !== a[f]).join("; ") })), ["item_id", "evidence_id", "source_url", "text_excerpt", "human_repeat_status", "human_primary_theme", "human_secondary_themes", "human_sentiment", "human_alternatives", "human_evidence_quote", "AI_repeat_status", "AI_primary_theme", "AI_secondary_themes", "AI_sentiment", "AI_alternatives", "AI_evidence_quote", "exact_match", "disagreement_type"]), "text/csv"); },
    "reset-weights": () => { W = W0(); localStorage.setItem(LOCAL_KEY, JSON.stringify({ w: W, r: R })); route(); },
    "x-ev-csv": () => download("uc_evidence.csv", toCSV(D.evidence, EV_COLS), "text/csv"),
    "x-ev-json": () => download("uc_evidence.json", JSON.stringify(D.evidence, null, 1), "application/json"),
    "x-opp": () => { oppState(); download("uc_opportunities.csv", toCSV(D.opportunities.items.map((o) => ({ ...o, ...Object.fromEntries(Object.entries(R[o.id]).map(([k, v]) => ["rating_" + k, v])), weighted_score: o.rejected ? null : weightedScore(R[o.id], W).score, n_counter: o.counter_ids.length, sources: Object.keys(o.source_diversity).length })), ["id", "hypothesis", "journey_stage", "theme", "n_support", "n_eligible", "n_counter", "sources", "rating_evidence_strength", "rating_retention_relevance", "rating_customer_value", "rating_customer_control", "rating_feasibility", "weighted_score", "retention_mechanism", "rejected", "constraint_note", "supporting_ids", "counter_ids"]), "text/csv"); },
    "x-stats": () => download("uc_stats.json", JSON.stringify(D.stats, null, 1), "application/json"),
    "x-slide": () => download("uc_engine_slide.md", slideSummary(), "text/markdown"),
    "retry-embed": () => AI.loadEmbedder().catch(() => {}), "retry-nli": () => AI.loadNLI().catch(() => {}), "retry-llm": () => AI.loadLLM(AI.aiState.llmId || AI.MODELS.llmOptions[0].id).catch(() => {}),
  };
  if (acts[act]) { e.preventDefault(); await acts[act](); }
});
window.addEventListener("hashchange", route);
loadData().then(route).catch((e) => { view().innerHTML = `<div class="card"><span class="pill bad">Could not load the evidence base</span> ${esc(e.message)}. If you opened index.html from disk, serve the folder instead (see README).</div>`; });
