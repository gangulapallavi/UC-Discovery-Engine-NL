// "Ask the Desk": answers questions from the uploaded data (online comments + the researcher's survey).
// Default mode is deterministic ("Evidence view"): the question is routed to an analysis, every number is computed
// from the data files, and every claim carries a source tag. Optional: an in-browser LLM rewrites the same facts.
import { esc, themesOf, bm25Index, tokens } from "./core.js";
import * as AI from "./ai.js";

let C; // context from app.js: { D, pool, tl, human, cap, sorted, evCard, openDrawer, pct }
export const initDesk = (ctx) => { C = ctx; };

// ------------------------------------------------------------------ survey access
const SV = {
  RETURN: /did you complete another Urban Company booking within the following 90/i, NEED: /did your household need another home service/i,
  NEXT: /what happened the next time/i, WHO: /who actually did the work/i, WHY: /did not give to Urban Company/i,
  BARRIERS: /Which TWO of these issues/i, ISSUES: /issues have you personally faced/i, REL: /relationship with the professional/i,
  CHOOSE: /strongest reason you would choose/i, IMPROVE: /which ONE improvement/i, TOOL: /tool that helps you keep track/i,
  CAT: /Which service category was this booking/i, CITY: /Which city do you live/i, HH: /describes your current household/i,
  FIND: /How did you first find/i, BOOKINGS: /how many Urban Company bookings/i, LEAD: /who usually takes the lead/i,
  SMOOTH: /how smooth was the overall/i, PLACE: /Urban Company is the place I go for/i, NEEDS6: /what home-service needs has your household had/i,
  TOMORROW: /If you needed each of these services tomorrow/i,
};
const q = (k) => C.D.survey?.questions.find((x) => SV[k].test(x.question));
const N = () => C.D.survey?.n_responses || 0;
const top = (k, n = 3, group) => { const x = q(k); if (!x) return []; const c = group ? x.by_return_status?.[group]?.counts || {} : x.counts || {}; return C.sorted(c).filter(([a]) => !/^(Other|I’m not sure.*)$/.test(a)).slice(0, n); };
const ans = (k, group) => { const x = q(k); return group ? x?.by_return_status?.[group]?.n ?? 0 : x?.n_answered ?? 0; };
const cnt = (k, label, group) => { const x = q(k); const c = group ? x?.by_return_status?.[group]?.counts : x?.counts; return c?.[label] ?? 0; };
const list = (pairs) => pairs.map(([a, v]) => `${lc(a)} (${v})`).join(", ");
const lc = (s) => (/^(I |UC|Urban|InstaHelp|[A-Z]{2})/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
function retGroups() {
  const x = q("RETURN"); const c = x?.counts || {};
  const yes = Object.entries(c).filter(([k]) => /^Yes/.test(k)).reduce((a, [, v]) => a + v, 0), no = c["No"] || 0;
  return { yes, no, base: yes + no, open: c["The full 90 days have not passed yet"] || 0, unsure: c["I’m not sure / can’t remember"] || 0 };
}

// ------------------------------------------------------------------ chips (source tags)
let CHIPS = {};
const chip = (id) => (CHIPS[id] ? `<button class="chip" data-act="chip" data-id="${id}" title="${esc(CHIPS[id].title)}">${id}</button>` : "");
function svChip(k) {
  const id = "SURVEY-" + k; const x = q(k); if (!x) return "";
  CHIPS[id] = { title: `Survey: ${x.question}`, kind: "survey", render: () => `<p class="small muted">Researcher survey, ${x.n_answered} of ${N()} answered${x.type === "multi_select" ? " (several answers allowed)" : ""}.</p>
    ${x.counts ? C.bars(C.sorted(x.counts).map(([a, v]) => [a, v, a]), { denom: x.n_answered, unit: "people", color: "var(--s5)" }) : `<ul>${x.answers.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>`}
    ${x.by_return_status ? `<h4 style="margin-top:18px">Split by 90-day return</h4>${C.table(["Return answer", "Answers"], Object.entries(x.by_return_status).map(([g, v]) => [`${esc(g)} <span class="faint">(n=${v.n})</span>`, esc(C.sorted(v.counts).map(([a, n]) => `${a}: ${n}`).join("; "))]))}` : ""}` };
  return chip(id);
}
function pubChip(id, title, items, note = "") {
  CHIPS[id] = { title, kind: "public", items, render: () => `<p class="small muted">${items.length} public feedback item${items.length === 1 ? "" : "s"}${note ? ". " + esc(note) : ""}</p>${items.slice(0, 60).map((r) => C.evCard(r)).join("")}` };
  return chip(id);
}
function mChip(id) {
  const s = C.D.stats, c = C.pool();
  const M = {
    "NOTE-BIAS": ["Why the data leans negative", () => `<p>${C.pct(c.filter((r) => r.sentiment === "negative").length, c.length)}% of online comments in view are negative, while ${cnt("ISSUES", "No issues faced")} of ${ans("ISSUES")} survey people faced no issues. Online comments over-represent complaints, and customers who quietly stop booking rarely post. Public counts show what people complain about, not how common it is.</p>`],
    "NOTE-CODING": ["How online comments were coded", () => `<p>Each item was tagged by an AI under a fixed prompt (repeat status, themes, alternatives, unmet needs), with a word-for-word supporting quote that code verified (${s.n_quote_verified}/${s.n_core} in the core set). Silence is never coded as not returning.</p>`],
    "NOTE-DATA": ["What data the Desk uses", () => `<p>${s.n_items} online comments kept, from ${Object.keys(s.by_platform).length} websites. AI read ${s.n_labelled} of them: the researcher's first set, plus a fair random sample of new Google Play and App Store reviews. ${s.n_core} are in the core set (India, not InstaHelp or Native). There is also the researcher's survey of ${N()} people. ${s.by_text_kind.paraphrase || 0} online comments are paraphrases. Business-context sources are kept separate.</p>`],
    "NOTE-WINDOW": ["Survey: people whose 90 days are over", () => { const g = retGroups(); return `<p>Of ${N()} people, ${g.yes} booked again within 90 days and ${g.no} did not. ${g.open} said 90 days had not yet passed and ${g.unsure} weren't sure; they are left out of the "full window" base of ${g.base}. Self-reported, small convenience sample.</p>`; }],
  };
  CHIPS[id] = { title: M[id][0], kind: "method", render: M[id][1] };
  return chip(id);
}

// ------------------------------------------------------------------ helpers over public data
const P = () => C.pool();
const withTheme = (ids) => P().filter((r) => themesOf(r).some((t) => [].concat(ids).includes(t)));
const leavers = () => P().filter((r) => ["explicit_non_repeat", "intent_not_to_return"].includes(r.repeat_status));
const stayers = () => P().filter((r) => ["completed_repeat", "intent_to_return"].includes(r.repeat_status));
const topThemes = (items, n = 3, exclude = []) => C.sorted(items.reduce((m, r) => { themesOf(r).forEach((t) => { if (!exclude.includes(t)) m[t] = (m[t] || 0) + 1; }); return m; }, {})).slice(0, n);
const themeList = (pairs) => pairs.map(([t, v]) => `${lc(C.tl(t))} (${v})`).join(", ");
const conf = (level, why) => ({ level, why });
function confFrom(nPublic, nSurvey) {
  if (nPublic >= 30 && nSurvey >= 15) return "Medium";
  if (nPublic >= 40) return "Medium";
  return "Low";
}
const CATS = [["ac_appliance_repair", /\b(ac|a\.c\.|air ?con|appliance|washing|fridge|repair|technician)\b/i], ["cleaning", /clean|bathroom|kitchen|deep clean/i], ["salon_beauty_spa", /salon|beauty|spa|massage|wax|facial|hair/i], ["electrician_plumber_carpenter", /electric|plumb|carpent/i], ["pest_control", /pest|termite|cockroach/i], ["water_purifier", /\bro\b|purifier|water filter/i], ["painting_waterproofing", /paint|waterproof|whitewash/i]];

// ------------------------------------------------------------------ analyses
const CAT_NAMES = { unknown: "Service not stated", ac_appliance_repair: "AC and appliance repair", cleaning: "Cleaning", salon_beauty_spa: "Salon, beauty and spa", electrician_plumber_carpenter: "Electrician, plumber and carpenter", pest_control: "Pest control", water_purifier: "Water purifier", native_products: "Native products", painting_waterproofing: "Painting and waterproofing", instahelp: "InstaHelp", other: "Other or unclear" };
const catName = (k) => CAT_NAMES[k] || C.cap(C.human(k));
const CITY_RE = /\b(bangalore|bengaluru|mumbai|delhi|ncr|gurgaon|gurugram|noida|hyderabad|chennai|pune|kolkata|ahmedabad|jaipur)\b/i;
const A = {};
A.why_not = () => {
  const g = retGroups(), noN = ans("NEED", "No"), noNeed = cnt("NEED", "No other need came up", "No");
  const lv = leavers(), lt = topThemes(lv, 3);
  const why = top("WHY", 3, "No"), who = top("WHO", 2, "No"), bar = top("BARRIERS", 3);
  const head = noN && noNeed / noN >= 0.4 ? "Often because no new need came up, and when one did, the job went to someone already known."
    : "Mostly because the next job went elsewhere or Urban Company wasn't front of mind.";
  return {
    headline: head,
    lead: `In the survey, ${g.no} of the ${g.base} people with a full 90-day window did not book again. ${noNeed} of those ${noN} said no other need came up. ${svChip("NEED")} ${mChip("NOTE-WINDOW")} When they gave a job elsewhere, their reasons were ${list(why)}. ${svChip("WHY")}`,
    bullets: [
      `For the most recent other job, non-returners used ${list(who)}. ${svChip("WHO")}`,
      `Asked what would stop them rebooking, everyone picked ${list(bar)}, but these are hypothetical. ${svChip("BARRIERS")}`,
      `Online comments from people who say they are leaving (${lv.length}) mention ${themeList(lt)} most. These are the loudest exits, not the quiet majority. ${pubChip("WEB-LEAVERS", "Online comments: stated leavers", lv)} ${mChip("NOTE-CODING")} ${mChip("NOTE-BIAS")}`,
    ],
    confidence: conf(confFrom(lv.length, g.base), `The survey's full-window base is ${g.base} people, and online comments show only ${lv.length} explicit exits.`),
    evidence: lv,
  };
};
A.why_rebook = () => {
  const g = retGroups(), st = stayers(), grp = "Yes — a different core service category";
  return {
    headline: "Returners book again when the result is reliable and a new need appears, often in a different category.",
    lead: `${g.yes} of ${g.base} people whose 90 days are over booked again, and ${cnt("RETURN", grp)} of them in a different category. ${svChip("RETURN")} ${mChip("NOTE-WINDOW")} Among them, the next need mostly went back to Urban Company (${cnt("NEXT", "Booked Urban Company again", grp)} of ${ans("NEXT", grp)}). ${svChip("NEXT")}`,
    bullets: [
      `What makes people pick a provider overall: ${list(top("CHOOSE", 3))}. ${svChip("CHOOSE")}`,
      `Public repeat users (${st.length}) talk about ${themeList(topThemes(st, 3))}. Several still complain about declining consistency. ${pubChip("WEB-STAYERS", "Online comments: repeat users", st)}`,
      `Routine services show up in repeat stories: regular bathroom cleaning, yearly AC service. ${pubChip("WEB-ROUTINE", "Online comments: routine or periodic use", P().filter((r) => (r.need_trigger || []).includes("periodic_maintenance")))}`,
    ],
    confidence: conf("Low", `Only ${st.length} online comments describe repeat use, and the survey base is ${g.base}.`), evidence: st,
  };
};
A.triggers = () => {
  const items = P().filter((r) => (r.need_trigger || []).length), tr = C.sorted(items.reduce((m, r) => { r.need_trigger.forEach((t) => (m[t] = (m[t] || 0) + 1)); return m; }, {}));
  const yes = cnt("NEED", "Yes, one other need") + cnt("NEED", "Yes, two or more needs");
  return {
    headline: "Something breaking, moving home or a festival. Planned maintenance is rarely mentioned.",
    lead: `Online comments name a trigger in only ${items.length} of ${P().length} items: ${tr.map(([t, v]) => `${C.human(t)} (${v})`).join(", ")}. ${pubChip("WEB-TRIGGERS", "Online comments naming a trigger", items)} In the survey, ${yes} of ${ans("NEED")} had another need within 90 days of their booking. ${svChip("NEED")}`,
    bullets: [`Needs households had in the last 6 months: ${list(top("NEEDS6", 4))}. ${svChip("NEEDS6")}`, `Who spots the need: ${list(top("LEAD", 2))}. ${svChip("LEAD")}`, `Only ${cnt("IMPROVE", "Timely reminders when a home-care task is actually due")} person picked reminders as the improvement that would help most. ${svChip("IMPROVE")}`],
    confidence: conf("Low", "People rarely post about the moment a need appears. This is an evidence gap to close in interviews."), evidence: items,
  };
};
A.alternatives = () => {
  const items = P().filter((r) => (r.alternatives || []).length), al = C.sorted(items.reduce((m, r) => { r.alternatives.forEach((t) => (m[t] = (m[t] || 0) + 1)); return m; }, {}));
  const off = P().filter((r) => (r.alternatives || []).includes("same_pro_off_app"));
  return {
    headline: `Usually a local person they already know. Urban Company got the most recent other job about as often as a familiar local did.`,
    lead: `For the most recent job besides the Urban Company booking, survey people used ${list(top("WHO", 4))}. ${svChip("WHO")} Reasons a job went elsewhere: ${list(top("WHY", 4))}. ${svChip("WHY")}`,
    bullets: [`Online comments name an alternative in ${items.length} items: ${al.map(([t, v]) => `${C.human(t)} (${v})`).join(", ")}. ${pubChip("WEB-ALTS", "Online comments naming an alternative", items)}`, off.length ? `One review describes professionals handing out a personal number to book the next visit outside the app. ${pubChip("WEB-OFFAPP", "Professional moves booking off-app", off)}` : "", `After the visit, ${cnt("REL", "They were a one-time provider; I did not keep their details")} of ${ans("REL")} kept no details of the professional, and ${cnt("REL", "I saved their number but have not contacted them")} saved a number but never used it. ${svChip("REL")}`].filter(Boolean),
    confidence: conf("Low", `Offline choices (neighbours, WhatsApp groups) rarely reach online comments. Survey n=${ans("WHO")}.`), evidence: items,
  };
};
A.expect = () => {
  const items = P().filter((r) => r.journey_stage === "post_service");
  return {
    headline: "That the fix lasts, and that someone answers if it doesn't.",
    lead: `${items.length} online comments describe the period after a visit. They mostly cover ${themeList(topThemes(items, 3))}: faults coming back within weeks, short warranties, follow-up visits that never happen. ${pubChip("WEB-POST", "Online comments: after the visit", items)}`,
    bullets: [`The improvement survey people picked most often was ${list(top("IMPROVE", 3))}. ${svChip("IMPROVE")}`, `What would worry them about a home-tracking tool: ${list(top("TOOL", 2))}. ${svChip("TOOL")}`],
    confidence: conf(items.length >= 15 ? "Medium" : "Low", "Expectations are stated mainly when broken, so positive expectations are under-represented."), evidence: items,
  };
};
A.category = (question) => {
  const hits = CATS.filter(([, re]) => re.test(question)).map(([k]) => k);
  const cats = (hits.length ? hits : ["cleaning", "ac_appliance_repair"]).slice(0, 3);
  const rows = cats.map((k) => { const it = P().filter((r) => r.category === k); return [k, it, topThemes(it, 3)]; });
  const ch = rows.map(([k, it]) => pubChip("WEB-" + k.toUpperCase().slice(0, 8), `Online comments: ${catName(k)}`, it)).join(" ");
  return {
    headline: rows.length > 1 ? `${catName(rows[0][0])} is mostly about ${lc(C.tl(rows[0][2][0]?.[0] || ""))}; ${lc(catName(rows[1][0]))} is mostly about ${lc(C.tl(rows[1][2][0]?.[0] || ""))}.` : `${catName(rows[0][0])}: mostly ${lc(C.tl(rows[0][2][0]?.[0] || ""))}.`,
    lead: rows.map(([k, it, t]) => `<strong>${catName(k)}</strong> (${it.length} items): ${themeList(t)}.`).join(" ") + " " + ch,
    bullets: [...(CITY_RE.test(question) ? [`You asked about ${esc(question.match(CITY_RE)[0])}, but only ${C.D.stats.city_known} online comment${C.D.stats.city_known === 1 ? "" : "s"} name a city, so this answer covers all cities. The survey city split is in ${svChip("CITY")}.`] : []), `Emergent themes by category: property damage is concentrated in cleaning (${P().filter((r) => r.category === "cleaning" && r.emergent_theme === "property_damage").length}), and diagnosis distrust in repairs (${P().filter((r) => r.emergent_theme === "diagnosis_distrust").length}).`, `In the survey, ${cnt("CAT", "Deep cleaning / bathroom or kitchen cleaning")} of ${ans("CAT")} anchor bookings were cleaning, so other categories are thin there. ${svChip("CAT")}`],
    confidence: conf(rows.every(([, it]) => it.length >= 20) ? "Medium" : "Low", "Category counts come from complaint-heavy online comments."), evidence: rows.flatMap(([, it]) => it),
  };
};
A.segments = () => ({
  headline: "Online comments rarely say city, household or how people found Urban Company, so segment splits rely on the survey.",
  lead: `City is written in ${C.D.stats.city_known} online comments, household type in ${C.D.stats.household_known} and acquisition channel in ${C.D.stats.channel_known}. ${mChip("NOTE-DATA")} Survey people: ${list(top("CITY", 3))} ${svChip("CITY")}; households: ${list(top("HH", 3))} ${svChip("HH")}.`,
  bullets: [`How they first found Urban Company: ${list(top("FIND", 4))}. ${svChip("FIND")}`, `Non-returners were mostly ${list(top("HH", 2, "No"))}, and returners in a new category were ${list(top("HH", 2, "Yes — a different core service category"))}. Groups this small only point at questions for interviews.`],
  confidence: conf("Low", `Survey n=${N()}, Bengaluru-heavy; public attributes are mostly missing.`), evidence: [],
});
A.unmet = () => {
  const items = P().filter((r) => (r.unmet_needs || []).length);
  const groups = C.unmetGroups(P());
  return {
    headline: "Reaching a human, confidence the fix will last, and continuity with someone who knows the home.",
    lead: `The AI extracted unmet needs from ${items.length} online comments. Grouped: ${C.sorted(Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length]))).map(([k, v]) => `${lc(k)} (${v})`).join(", ")}. ${pubChip("WEB-UNMET", "Online comments with an unmet need", items)}`,
    bullets: [`Survey improvements people would value, without discounts: ${list(top("IMPROVE", 4))}. ${svChip("IMPROVE")}`, `${C.D.stats.satisfied_non_returners.length} online comment shows a satisfied customer who still didn't return. Silent leavers are the biggest gap. ${mChip("NOTE-BIAS")}`],
    confidence: conf("Low", "Unmet needs are sparse in reviews and were extracted by AI. Validate them in interviews."), evidence: items,
  };
};
A.satisfied = () => {
  const ids = C.D.stats.satisfied_non_returners.map((i) => C.D.byId[i]).filter(Boolean), g = retGroups();
  const smooth = q("SMOOTH")?.by_return_status?.No?.counts || {};
  return {
    headline: "Because the relationship ends at job done: no need comes up soon, and nothing keeps Urban Company front of mind when it does.",
    lead: `Non-returners in the survey mostly rated their last experience ${C.sorted(smooth).map(([k, v]) => `${k}/5 (${v})`).join(", ")}, so they were not unhappy. ${svChip("SMOOTH")} ${cnt("REL", "They were a one-time provider; I did not keep their details", "No")} of ${ans("REL", "No")} kept no details of the professional ${svChip("REL")}, and "I did not think of Urban Company" came up ${cnt("WHY", "I did not think of Urban Company")} times. ${svChip("WHY")}`,
    bullets: [`Online comments almost never show this group: ${ids.length} item${ids.length === 1 ? "" : "s"}. ${pubChip("WEB-SATNR", "Satisfied but did not return", ids)} ${mChip("NOTE-BIAS")}`, `Survey base for the 90-day question: ${g.base}. ${mChip("NOTE-WINDOW")}`],
    confidence: conf("Low", "This rests on a small survey; public data is nearly silent on satisfied leavers."), evidence: ids,
  };
};
A.pro = () => {
  const items = withTheme(["same_professional", "no_continuity"]);
  return {
    headline: "Most customers don't keep a link to the professional, and the few who want the same person again often can't get them.",
    lead: `${cnt("REL", "They were a one-time provider; I did not keep their details")} of ${ans("REL")} treated the professional as one-time. ${cnt("REL", "I saved their number but have not contacted them")} saved a number but never used it, and ${cnt("REL", "I wanted the same professional again but could not reach / rebook them")} wanted the same person but couldn't rebook. ${svChip("REL")}`,
    bullets: [`"They have worked in my home before" is one of the top reasons to choose a provider (${cnt("CHOOSE", "They have worked in my home before")}). ${svChip("CHOOSE")}`, `Online comments about continuity or the same professional: ${items.length}. They describe a new cleaner each week who needs a full briefing again, or a preferred professional cancelling. ${pubChip("WEB-PRO", "Online comments: same professional or continuity", items)}`],
    confidence: conf("Low", "Small survey; few online comments."), evidence: items,
  };
};
A.bias = () => {
  const c = P(), neg = c.filter((r) => r.sentiment === "negative").length, rs = C.D.stats.repeat_status || {};
  return {
    headline: "Yes. Online comments lean heavily negative, and people who quietly stop booking are almost invisible in them.",
    lead: `${C.pct(neg, c.length)}% of the ${c.length} online comments in view are negative. In the survey, ${cnt("ISSUES", "No issues faced")} of ${ans("ISSUES")} customers said they faced no issues at all. ${mChip("NOTE-BIAS")} ${svChip("ISSUES")}`,
    bullets: [`Only ${(rs.completed_repeat || 0) + (rs.explicit_non_repeat || 0) + (rs.intent_not_to_return || 0) + (rs.intent_to_return || 0)} online comments say whether the writer booked again; ${rs.unknown || 0} don't. Silent leavers rarely post, so the survey is the main window on them. ${mChip("NOTE-WINDOW")}`, `Public counts show what people complain about, not how common each problem is. Use them to find themes, then size themes with the survey and interviews.`, `The Findings section has a bias toggle that reweights online comments toward a typical star mix, so you can see which themes survive.`],
    confidence: conf("High", "Direct counts from the data files."), evidence: [],
  };
};
A.interviews = () => {
  const iv = C.interviews?.();
  if (!iv) return { headline: "No interviews have been added yet.", lead: `The Desk answers from public feedback and the survey only. Real, consented interviews will be added as another source (How it works) once they're run. ${mChip("NOTE-DATA")}`, bullets: [], confidence: conf("High", "No interview data is loaded."), evidence: [] };
  const ids = [...new Set(iv.items.map((r) => r.interview_id))];
  return {
    headline: `${ids.length} real interview${ids.length === 1 ? "" : "s"} so far, with ${iv.items.length} quote${iv.items.length === 1 ? "" : "s"}.`,
    lead: `Booked again within 90 days: ${Object.entries(iv.returned_90d || {}).map(([k, v]) => `${C.human(k)} ${v}`).join(", ")}. Themes raised: ${C.sorted(iv.themes || {}).slice(0, 4).map(([k, v]) => `${C.human(k)} (${v})`).join(", ")}.`,
    bullets: iv.items.slice(0, 3).map((r) => `“${esc(r.quote.slice(0, 200))}” (${esc(r.interview_id)})`),
    confidence: conf("Low", "A handful of interviews explains reasons; it can't size them."), evidence: [],
  };
};
A.data = () => ({
  headline: `${C.D.stats.n_labelled} online comments read by AI (out of ${C.D.stats.n_items} kept) and a ${N()}-person survey, all real and traceable.`,
  lead: `${mChip("NOTE-DATA")} Platforms: ${C.sorted(C.D.stats.by_platform).map(([k, v]) => `${C.human(k)} ${v}`).join(", ")}. The AI's supporting quotes were verified word for word (${C.D.stats.n_quote_verified}/${C.D.stats.n_core}). ${mChip("NOTE-CODING")}`,
  bullets: [`Accuracy against a human: ${C.golden() ? C.golden().headline + " on the blind golden set" : "pending; the 20-item golden set is waiting for blind human labels"}.`, `Biases: complaint-heavy sources, silent leavers missing, sparse city and household details. ${mChip("NOTE-BIAS")}`],
  confidence: conf("High", "These are direct counts of the data files."), evidence: [],
});
A.opps = () => {
  const o = C.D.opportunities.items.filter((x) => !x.rejected).sort((a, b) => (b.ratings.evidence_strength || 0) - (a.ratings.evidence_strength || 0) || b.n_support - a.n_support).slice(0, 4);
  return {
    headline: "The strongest evidence is for reliability and recovery. The biggest untested opportunity is the moment after job done.",
    lead: `By evidence strength: ${o.map((x) => `${x.id} ${lc(x.hypothesis.replace(/\.$/, ""))} (${x.n_support} items, ${x.ratings.evidence_strength}/5)`).join("; ")}. ${o.map((x) => pubChip("WEB-" + x.id, `${x.id} supporting items`, x.supporting_ids.map((i) => C.D.byId[i]).filter(Boolean), x.hypothesis)).join(" ")}`,
    bullets: [`Many of the top-evidence problems sit on the supply side (professional management), which is out of scope. Customer-side levers are post-visit records, guided diagnosis and easy rebooking of a trusted pro. Those were the top survey picks: ${list(top("IMPROVE", 3))}. ${svChip("IMPROVE")}`, `Pricing ideas are rejected by the case constraints. Rate the rest in the Opportunities section.`],
    confidence: conf("Medium", "Evidence strength is computed; value and feasibility still need your judgement."), evidence: [],
  };
};

// ------------------------------------------------------------------ summaries over all comments
const rp = (a, b) => Math.round(C.pct(a, b));
const UNHAPPY = () => P().filter((r) => r.sentiment === "negative" || r.sentiment === "mixed");
const HAPPY = () => P().filter((r) => r.sentiment === "positive");
const PROBLEMS = {
  support_resolution: "no one fixes it when something goes wrong", availability_cancellation: "workers cancel late or don't turn up",
  trust_inconsistency: "the work is poor or changes from visit to visit", price_perception: "prices and extra fees feel too high",
  app_experience: "the app is slow or buggy", "emergent:property_damage": "things get damaged during the visit",
  local_preference: "a local person feels cheaper or easier", choice_difficulty: "it isn't clear what a service includes",
  safety_privacy: "safety or behaviour worries", same_professional: "they can't keep the same worker", no_continuity: "nothing happens after the job",
};
const chipCode = (t) => "WEB-" + t.replace(/^emergent:/, "").replace(/[^a-z]/gi, "").toUpperCase().slice(0, 10);
const quoteOf = (r) => (r.quote_verified && r.supporting_quote ? r.supporting_quote : r.raw_text.slice(0, 150) + (r.raw_text.length > 150 ? "…" : ""));
function pickQuotes(items, n = 2, re, theme) {
  const seen = new Set(), score = (r) => (theme && r.primary_theme === theme) * 3 + (re ? re.test(quoteOf(r)) * 10 + re.test(r.raw_text) : 0) + (quoteOf(r).length >= 35) * 3 + (r.text_kind !== "paraphrase") * 4 + !!r.quote_verified * 2 + ["explicit_non_repeat", "intent_not_to_return"].includes(r.repeat_status) * 2 + Math.min((r.supporting_quote || "").length, 120) / 60;
  return [...items].sort((a, b) => score(b) - score(a) || String(a.evidence_id).localeCompare(b.evidence_id)).filter((r) => { const k = r.platform; if (seen.has(k) && seen.size < n) return false; seen.add(k); return true; }).slice(0, n);
}
function quoteFor(r, re) {
  const q = quoteOf(r);
  if (!re || re.test(q) || !re.test(r.raw_text)) return q;
  const sent = r.raw_text.split(/(?<=[.!?])\s+|\n+/).find((x) => re.test(x)) || q;
  return sent.length > 170 ? sent.slice(0, 167) + "…" : sent;
}
const TOPIC_RE = () => Object.fromEntries(THEME_KEYS);
const qline = (r, re) => `“${esc(quoteFor(r, re))}” <span class="tiny faint">(${esc(C.human(r.platform))}, ${esc(r.published_at || "undated")})</span>`;
function rankProblems(u) {
  const m = {}; for (const r of u) for (const t of new Set(themesOf(r))) if (PROBLEMS[t]) m[t] = (m[t] || 0) + 1;
  return C.sorted(m);
}
const joinAnd = (xs) => (xs.length < 2 ? xs.join("") : xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1]);
A.complaints = () => {
  const u = UNHAPPY(), all = P(), ranked = rankProblems(u), top4 = ranked.slice(0, 4), lv = u.filter((r) => ["explicit_non_repeat", "intent_not_to_return"].includes(r.repeat_status));
  return {
    headline: `Mostly because ${joinAnd(ranked.slice(0, 3).map(([t]) => PROBLEMS[t]))}.`,
    lead: `${u.length} of ${all.length} online comments in view (${rp(u.length, all.length)}%) are unhappy. Ranked by how often each reason comes up in them: ${ranked.slice(0, 6).map(([t, v]) => `${lc(C.tl(t))} ${rp(v, u.length)}% ${pubChip(chipCode(t), `Unhappy comments: ${C.tl(t)}`, u.filter((r) => themesOf(r).includes(t)))}`).join(", ")}. One comment can give more than one reason.`,
    bullets: [
      ...top4.map(([t, v]) => { const re = TOPIC_RE()[t], qs = pickQuotes(u.filter((r) => themesOf(r).includes(t)), 1, re, t); return `<strong>${esc(C.tl(t))}</strong> (${v}): ${qs.map((r) => qline(r, re)).join(" ")}`; }),
      `${lv.length} of these people say they won't come back. They mention ${themeList(topThemes(lv, 3).filter(([t]) => PROBLEMS[t]))}. ${pubChip("WEB-LEAVERS", "Unhappy comments that say they won't come back", lv)}`,
      `In the survey, the issues people said would stop them rebooking were ${list(top("BARRIERS", 3))}. ${svChip("BARRIERS")}`,
      `Unhappy people write more, so these are the loudest reasons, not a measure of how many customers feel this. ${mChip("NOTE-BIAS")}`,
    ],
    confidence: conf(u.length >= 100 ? "Medium" : "Low", `Based on ${u.length} unhappy comments from ${new Set(u.map((r) => r.platform)).size} websites, each reason backed by exact quotes.`),
    evidence: u,
  };
};
const LIKES = [["Polite, good behaviour", /polite|behaviou?r|humble|courteous|nice person|well.?mannered|respectful/i], ["Good, neat work", /neat|clean|excellent work|good work|great job|good job|thorough|perfect|quality/i],
  ["On time and quick", /on time|punctual|timely|quick|fast|prompt|in time|on tym/i], ["Easy and convenient", /easy|convenient|hassle|one place|one platform|all in one|user friendly|time saving/i],
  ["Skilled and professional", /professional|skilled|expert|knowledge|trained|explained/i], ["Worth the money", /worth|reasonable|value|affordable|fair price|no hidden/i]];
A.praise = () => {
  const h = HAPPY(), all = P(), rows = LIKES.map(([k, re]) => [k, h.filter((r) => re.test(r.raw_text))]).filter(([, it]) => it.length).sort((a, b) => b[1].length - a[1].length);
  return {
    headline: `People like it when ${joinAnd(rows.slice(0, 3).map(([k]) => lc(k).replace(/^good, neat work$/, "the work is neat").replace(/^polite, good behaviour$/, "the worker is polite").replace(/^on time and quick$/, "the worker is on time").replace(/^easy and convenient$/, "booking is easy").replace(/^skilled and professional$/, "the worker is skilled").replace(/^worth the money$/, "it feels worth the money")))}.`,
    lead: `${h.length} of ${all.length} online comments in view (${rp(h.length, all.length)}%) are happy. What they praise: ${rows.map(([k, it], i) => `${lc(k)} (${it.length}) ${pubChip("WEB-LIKE" + (i + 1), `Happy comments: ${k}`, it)}`).join(", ")}. ${pubChip("WEB-HAPPY", "All happy comments", h)}`,
    bullets: [
      ...rows.slice(0, 3).map(([k, it]) => `<strong>${esc(k)}</strong>: ${pickQuotes(it.filter((r) => (r.raw_text || "").length > 25), 1, LIKES.find(([x]) => x === k)[1]).map((r) => qline(r, LIKES.find(([x]) => x === k)[1])).join(" ")}`),
      `In the survey, the strongest reasons to pick a provider were ${list(top("CHOOSE", 3))}. ${svChip("CHOOSE")}`,
      `Happy comments are short and rarely say if the person booked again, so they show what works, not why people return.`,
    ],
    confidence: conf(h.length >= 80 ? "Medium" : "Low", `Grouped by keywords in ${h.length} happy comments. Most are short.`), evidence: h,
  };
};
A.overview = () => {
  const u = UNHAPPY(), all = P(), ranked = rankProblems(u), g = retGroups(), local = cnt("WHO", "A local person I already knew"), ucw = cnt("WHO", "Urban Company");
  return {
    headline: "People stop booking when a visit doesn't go as promised and no one helps put it right. Many quietly go back to a local person they know.",
    lead: `From ${all.length} online comments and a ${N()}-person survey. ${rp(u.length, all.length)}% of comments are unhappy. ${mChip("NOTE-DATA")}`,
    bullets: [
      `<strong>Top reasons in unhappy comments:</strong> ${ranked.slice(0, 4).map(([t, v]) => `${lc(C.tl(t))} ${rp(v, u.length)}% ${pubChip(chipCode(t), `Unhappy comments: ${C.tl(t)}`, u.filter((r) => themesOf(r).includes(t)))}`).join(", ")}.`,
      `<strong>Damage is a surprise finding:</strong> ${withTheme(["emergent:property_damage"]).length} comments say something at home was damaged. ${pubChip("WEB-DAMAGE", "Comments about damage", withTheme(["emergent:property_damage"]))}`,
      `<strong>Where the next job goes:</strong> in the survey, a local person they knew (${local}) about as often as Urban Company (${ucw}). ${svChip("WHO")}`,
      `<strong>Booking again:</strong> ${g.yes} of ${g.base} survey people whose 90 days are over booked again. ${svChip("RETURN")} ${mChip("NOTE-WINDOW")}`,
      `<strong>What works:</strong> polite, on-time, skilled workers and easy booking. ${pubChip("WEB-HAPPY", "All happy comments", HAPPY())}`,
      `Price comes up too (${rp((ranked.find(([t]) => t === "price_perception") || [0, 0])[1], u.length)}% of unhappy comments), but changing price is outside this case.`,
    ],
    confidence: conf("Medium", "Many comments and several websites agree on the top reasons. The survey is small, and online comments lean negative."), evidence: u,
  };
};
function themeAnswer(tid) {
  const it = withTheme([tid]), lv = it.filter((r) => ["explicit_non_repeat", "intent_not_to_return"].includes(r.repeat_status));
  const cats = C.sorted(it.reduce((m, r) => ((m[r.category] = (m[r.category] || 0) + 1), m), {})).slice(0, 3);
  return {
    headline: `${C.tl(tid)} comes up in ${it.length} of ${P().length} online comments.`,
    lead: `Most often in ${cats.map(([k, v]) => `${lc(catName(k))} (${v})`).join(", ")}. ${lv.length} of these come${lv.length === 1 ? "s" : ""} from people who say they are leaving. ${pubChip("WEB-T", `Online comments: ${C.tl(tid)}`, it)} ${mChip("NOTE-BIAS")}`,
    bullets: [...pickQuotes(it, 2, TOPIC_RE()[tid], tid).map((r) => `In their words: ${qline(r, TOPIC_RE()[tid])}`), `${rp(it.filter((r) => r.sentiment === "negative" || r.sentiment === "mixed").length, it.length)}% of these comments are unhappy.`, `Related survey answer, what would stop people rebooking: ${list(top("BARRIERS", 3))}. ${svChip("BARRIERS")}`],
    confidence: conf(confFrom(it.length, 0), "Counts are from complaint-heavy online comments, so they show salience, not prevalence."), evidence: it,
  };
}
const ROUTES = [
  ["interviews", /interview|simulat/i],
  ["overview", /summar|overview|big picture|in short|tl;?dr|main (problem|finding|issue)|key (finding|insight)|what does the data (say|show)|what did (we|you) (find|learn)|tell me about (the )?(data|customers|urban)/i],
  ["satisfied", /(satisf|happy|good experience|liked).*(not|n't|never|don.?t).*(book|return|come back|use)|silent|quiet/i],
  ["bias", /\bbias|skew|representative|lean.? negative|(data|comments|reviews) .*too negative|complain(t|ers)? only/i],
  ["praise", /\b(like|loves?|praise|enjoy|happy with|good about|best about|positive|works well|appreciate)\b/i],
  ["complaints", /hate|dislike|complain|annoy|angry|frustrat|unhappy|upset|bad (about|experience|review)|worst|what.?s wrong|go(es)? wrong|biggest (problem|issue)|pain point|negative|criticis|why .*(rate|review).* low|1.?star/i],
  ["why_not", /(why|reason).*(not|n't|never|stop|don.?t|didn.?t|leave|churn|drop)|second time|not (book|come|return)|churn|drop.?off|stop using|leave/i],
  ["why_rebook", /(why|what makes).*(book again|return|come back|repeat|loyal|stay)|repeat customer|loyal/i],
  ["triggers", /trigger|need (a )?service again|need .* again|next need|notice|recogni|when do .*need|realis|realiz|what prompts|remind/i],
  ["alternatives", /local|alternative|instead|competitor|neighbou?r|whatsapp|off.?app|other (app|provider)|who do they (turn|call|go)|switch/i],
  ["pro", /same (pro|professional|person|cleaner|technician|worker)|relationship|professional('s)? number|rebook (the|a) pro/i],
  ["expect", /expect|after (the )?(service|visit|booking)|post.?service|follow.?up|warranty/i],
  ["category", /\b(ac|cleaning|salon|spa|appliance|repair|plumb|electric|carpent|pest|purifier|paint|waterproof|categor)/i],
  ["segments", /city|bangalore|bengaluru|hyderabad|household|family|elders|channel|acquisition|how .*find|segment|\bage\b/i],
  ["unmet", /unmet|need(s)? .*(not|un)met|missing|wish|gap|pain point/i],
  ["opps", /opportunit|\bideas?\b|what should|recommend|solution|fix|improve|priorit|mvp|build/i],
  ["data", /how many|data|source|coverage|method|accura|valid|bias|trust (the|this)|reliable is/i],
];
const THEME_KEYS = [["emergent:property_damage", /damag|\bbroke\b|\bbroken\b|scratch|\bacid\b|ruin|rusted/i], ["availability_cancellation", /cancel|no.?show|late|slot|delay|reschedul/i], ["support_resolution", /support|refund|complain|customer care|help ?cent/i], ["price_perception", /price|expensive|cost|charge|fee/i], ["trust_inconsistency", /quality|inconsisten|trust|rude|unskilled/i], ["safety_privacy", /safe|privacy|theft|conduct/i], ["choice_difficulty", /choose|package|confus|which service|included|include/i], ["app_experience", /\bapp\b.*(slow|crash|bug|hang|glitch)|crash|glitch|otp|login/i], ["local_preference", /local (person|guy|technician|maid|people)|own maid|regular maid/i], ["same_professional", /same (worker|pro|person|cleaner|technician)/i]];

// ------------------------------------------------------------------ fallback: retrieval-based
let bm;
function fallback(question) {
  const items = P(); if (!bm || bm.n !== items.length) bm = { f: bm25Index(items.map((r) => `${r.raw_text} ${themesOf(r).map(C.tl).join(" ")} ${r.category}`)), n: items.length };
  const sc = bm.f(question), ranked = items.map((r, i) => [r, sc[i]]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([r]) => r);
  const qt = new Set(tokens(question));
  const sq = C.D.survey.questions.filter((x) => tokens(x.question).filter((w) => qt.has(w)).length >= 2).slice(0, 2);
  if (!ranked.length && !sq.length) return { headline: "The uploaded data doesn't cover this question.", lead: `No online comment or survey question matches it closely. ${mChip("NOTE-DATA")} Try rephrasing, or treat it as a question for the interviews.`, bullets: [], confidence: conf("Low", "No matching evidence."), evidence: [] };
  const keys = Object.keys(SV).filter((k) => sq.some((x) => SV[k].test(x.question)));
  return {
    headline: ranked.length ? `The closest evidence points to ${lc(C.tl(topThemes(ranked, 1)[0]?.[0] || "other_emergent"))}.` : "The survey speaks to this more than online comments do.",
    lead: `${ranked.length ? `The ${ranked.length} most related online comments centre on ${themeList(topThemes(ranked, 3))}. ${pubChip("WEB-MATCH", "Most related online comments", ranked)}` : ""} ${keys.map((k) => `Survey, "${esc(q(k).question)}": ${list(top(k, 3))}. ${svChip(k)}`).join(" ")}`,
    bullets: [...(ranked.length ? [`Mood of these comments: ${rp(ranked.filter((r) => r.sentiment === "negative" || r.sentiment === "mixed").length, ranked.length)}% unhappy.`, ...pickQuotes(ranked, 2).map((r) => `In their words: ${qline(r)}`)] : []), "There is no ready-made analysis for this question, so this answer is built from the closest matching comments. Read the sources before relying on it."],
    confidence: conf("Low", "Matched by keywords, not a dedicated analysis."), evidence: ranked,
  };
}

export function answer(question) {
  CHIPS = {};
  const route = ROUTES.find(([, re]) => re.test(question));
  const th = THEME_KEYS.find(([, re]) => re.test(question));
  let a, kind;
  if (route && th && !/\b(data|source|survey|bias)\b/i.test(question) && ["data", "opps", "category", "complaints"].includes(route[0]) && !(route[0] === "category" && CATS.some(([, re]) => re.test(question)))) { kind = "theme"; a = themeAnswer(th[0]); }
  else if (route) { kind = route[0]; a = A[kind](question); }
  else if (th) { kind = "theme"; a = themeAnswer(th[0]); }
  else { kind = "fallback"; a = fallback(question); }
  a.kind = kind; a.chips = { ...CHIPS }; a.question = question;
  return a;
}

// ------------------------------------------------------------------ rendering
function fullAnalysis(a) {
  const ev = a.evidence || [];
  const sv = Object.entries(a.chips).filter(([, c]) => c.kind === "survey");
  return `<div class="small">
    ${sv.map(([id, c]) => `<h4>${id}: ${esc(c.title.replace(/^Survey: /, ""))}</h4>${c.render()}`).join("")}
    ${ev.length ? `<h4>Public evidence (${ev.length})</h4><p class="muted">Booked again? ${C.sorted(ev.reduce((m, r) => ((m[r.repeat_status] = (m[r.repeat_status] || 0) + 1), m), {})).map(([k, v]) => `${C.human(k)} ${v}`).join(", ")}. Sources: ${C.sorted(ev.reduce((m, r) => ((m[r.platform] = (m[r.platform] || 0) + 1), m), {})).map(([k, v]) => `${C.human(k)} ${v}`).join(", ")}.</p>${ev.slice(0, 6).map((r) => C.evCard(r)).join("")}` : ""}
    <h4>Check for bias</h4>${CHIPS_STATIC_BIAS()}</div>`;
}
const CHIPS_STATIC_BIAS = () => { const c = C.pool(); return `<p class="muted">${C.pct(c.filter((r) => r.sentiment === "negative").length, c.length)}% of online comments are negative; ${cnt("ISSUES", "No issues faced")} of ${ans("ISSUES")} surveyed customers faced no issues. Counts are items, not people. Survey is self-reported, n=${N()}.</p>`; };
export function renderAnswer(a, i, extra = "") {
  return `<div class="msg user"><div class="bubble">${esc(a.question)}</div></div>
  <article class="msg desk" id="ans-${i}"><div class="desk-head"><span class="desk-ico" aria-hidden="true">✦</span><strong>The Desk</strong><span class="pill">${extra ? "Written by AI from the data" : "From the data"}</span></div>
    ${extra || `<p><strong>${esc(a.headline)}</strong> ${a.lead}</p>${a.bullets.length ? `<ul>${a.bullets.map((b) => `<li>${b}</li>`).join("")}</ul>` : ""}`}
    <p><strong>How sure: ${a.confidence.level}.</strong> ${esc(a.confidence.why)}</p>
    <details class="full"><summary>See all the numbers and comments</summary>${fullAnalysis(a)}</details>
    <p class="tiny faint">Showing: ${C.scopeLabel()} · worked out on your device</p>
    <div class="desk-actions"><button class="link" data-act="desk-copy" data-i="${i}">⧉ Copy</button><button class="link" data-act="desk-sources" data-i="${i}">☰ Sources</button></div>
  </article>`;
}
export function plainText(a) {
  const strip = (h) => h.replace(/<button[^>]*>([^<]*)<\/button>/g, "[$1]").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  return `${a.question}\n\n${a.headline} ${strip(a.lead)}\n${a.bullets.map((b) => "- " + strip(b)).join("\n")}\nHow sure: ${a.confidence.level}. ${a.confidence.why}`;
}
export function sourcesHTML(a) { return Object.entries(a.chips).map(([id, c]) => `<h4 style="margin-top:20px"><span class="chip">${id}</span> ${esc(c.title)}</h4>${c.render()}`).join(""); }
export function chipHTML(a, id) { return a.chips[id] ? a.chips[id].render() : ""; }

// Optional generative rewrite with the in-browser LLM: it receives ONLY the computed facts and evidence.
export async function llmRewrite(a, modelId) {
  await AI.loadLLM(modelId);
  const facts = plainText(a);
  const ev = (a.evidence || []).slice(0, 8);
  const r = await AI.answerLLM(`${a.question}\n\nUse these computed facts (do not change any number): ${facts}`, ev, { note: "facts above were computed by code" });
  const ck = AI.checkAnswer(r.text, ev, { facts });
  const shown = esc(r.text.replace(/\s*\**\[(E[0-9A-F]{8})(,\s*E[0-9A-F]{8})*\]\**/g, "").replace(/[ \t]{2,}/g, " ")).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return { html: `<div class="answer">${shown}</div><p class="small">${ck.badCites.length ? `<span class="pill bad">invented IDs: ${esc(ck.badCites.join(", "))}</span>` : `<span class="pill good">citations real</span>`}${ck.badNums.length ? `<span class="pill warn">numbers not in the facts: ${esc(ck.badNums.join(", "))}</span>` : `<span class="pill good">numbers traced</span>`} · ${esc(r.model)}</p>`, model: r.model };
}
