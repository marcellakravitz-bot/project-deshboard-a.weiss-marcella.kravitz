// =============================================================================
//  control/admin.js — טבלת שליטה (control table). A. Weiss dashboard
//  control build 1 · 21.12.2026 (site: build 361)
//
//  Her decisions (21.12.2026):
//    • a cube of its own that READS what the project already has: the bill of
//      quantities she uploads in the project settings, and the SUB / SD /
//      supply statuses of the Item Tracker. No folder, no second import, and
//      nothing here ever writes to the BOQ or to the Item Tracker.
//    • version 1: tabs הכל · כמויות · אישורים · לו״ז. Budget, orders, changes
//      and handover come in the next version (the BOQ reader does not keep
//      the price today).
//    • what is typed here (PMO quantity, dates, actual progress, notes) is
//      kept in its own app_state row per project, "project-control:<id>",
//      with a history of every change. The contract quantity is never
//      overwritten: it is shown locked, from the BOQ.
//
//  BiNA table rules: dark primary header with white text, light group rows
//  for chapter and sub-chapter, white item rows, 1px grid, centred, sticky
//  header, vertical scroll only. Status colours are the fixed BiNA ones.
//
//  Storage: app_state key "project-control:<projectId>", value
//    { v: 1,
//      rows:    { <code>: { pmoQty, progress, planStart, planEnd, actStart, actEnd } },
//      history: { <code>: [ { id, f, from, to, at, by } ] },
//      notes:   { <code>: [ { id, t, at, by } ] } }
//  Administrator only (the cube is admin-only, and app_state RLS lets only
//  the administrator write a key the main save loop does not own).
//  Saving follows the tasks module: what was edited, merged over what is in
//  the database, guarded by updated_at; a run that was overtaken stops.
// =============================================================================
import React, { useEffect, useMemo, useRef, useState } from "react";
import htm from "https://esm.sh/htm@3.1.1";
import { ChevronDown, ChevronLeft, ChevronRight, History, MessageSquarePlus, Search, X, Lock } from "lucide-react";
import { supabase, SB_DECISIONS, SD_STATUSES } from "../sign.js";

const html = htm.bind(React.createElement);
export const CONTROL_BUILD = "control build 1 · 21.12.2026";
if (typeof console !== "undefined") console.info(CONTROL_BUILD);

const KEY = (pid) => "project-control:" + pid;
const uid = () => `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fmtDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
const fmtStamp = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${fmtDate(iso)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const num = (v) => { if (v === "" || v == null) return null; const n = Number(String(v).replace(/[^\d.\-]/g, "")); return isFinite(n) ? n : null; };
const fmtNum = (v) => (v == null || v === "" ? "" : Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 }));
const blankDoc = () => ({ v: 1, rows: {}, history: {}, notes: {} });

// The fixed BiNA status colours.
const ST = { approved: "#3f805d", pending: "#c68d35", rejected: "#b94a48", action: "#d97736", info: "#46779d", draft: "#919191" };

const L = {
  title: ["טבלת שליטה", "Control table"],
  tabs: { all: ["הכל", "All"], qty: ["כמויות", "Quantities"], appr: ["אישורים", "Approvals"], sched: ["לו״ז", "Schedule"] },
  code: ["סעיף", "Item"], desc: ["תיאור", "Description"], unit: ["יח׳", "Unit"],
  qtyBoq: ["כמות חוזה", "Contract qty"], qtyLli: ["כמות בפועל (LLI)", "Actual qty (LLI)"], qtyPmo: ["כמות PMO", "PMO qty"], qtyGap: ["פער PMO מחוזה", "PMO vs contract"],
  sub: ["SUB", "SUB"], sd: ["SD", "SD"], supply: ["אספקה", "Supply"],
  planStart: ["התחלה מתוכננת", "Planned start"], planEnd: ["סיום מתוכנן", "Planned finish"],
  actStart: ["התחלה בפועל", "Actual start"], actEnd: ["סיום בפועל", "Actual finish"],
  progress: ["התקדמות בפועל %", "Actual progress %"], expected: ["התקדמות צפויה %", "Expected %"], gap: ["פער", "Gap"],
  notes: ["הערות", "Notes"], hist: ["היסטוריה", "History"],
  search: ["חיפוש סעיף או תיאור", "Search item or description"],
  noBoq: ["לפרויקט הזה עוד לא הועלה כתב כמויות. מעלים אותו בהגדרות הפרויקט, והטבלה נבנית ממנו.", "No bill of quantities yet. Upload it in the project settings and the table is built from it."],
  loading: ["טוען…", "Loading…"], saving: ["שומר…", "Saving…"], saved: ["נשמר", "Saved"],
  saveFail: ["השמירה נכשלה: ", "Save failed: "], loadFail: ["טעינת טבלת השליטה נכשלה: ", "Loading the control table failed: "],
  none: ["אין", "None"], notSent: ["טרם נשלח", "Not sent"], sent: ["נשלח, ממתין", "Sent, pending"],
  noteAdd: ["הוספת הערה", "Add note"], noteEmpty: ["אין הערות עדיין", "No notes yet"], histEmpty: ["אין שינויים עדיין", "No changes yet"],
  close: ["סגירה", "Close"], add: ["הוספה", "Add"],
  locked: ["מכתב הכמויות, לא ניתן לעריכה", "From the BOQ, not editable"],
  openAll: ["פתיחת הכל", "Open all"], closeAll: ["סגירת הכל", "Close all"],
  fields: { pmoQty: ["כמות PMO", "PMO qty"], progress: ["התקדמות בפועל", "Actual progress"], planStart: ["התחלה מתוכננת", "Planned start"], planEnd: ["סיום מתוכנן", "Planned finish"], actStart: ["התחלה בפועל", "Actual start"], actEnd: ["סיום בפועל", "Actual finish"] },
};
const tr = (pair, he) => (Array.isArray(pair) ? (he ? pair[0] : pair[1]) : "");

// ---------------------------------------------------------------- the tree
// The BOQ tree as the dashboard keeps it: chapters > subs > items, each item
// { code "CC.SS.IIII", he, en, unit, qty }.
function buildTree(boqData) {
  const out = [];
  ((boqData && boqData.chapters) || []).forEach((ch) => {
    const chCode = ch.code || String(ch.c).padStart(2, "0");
    const subs = [];
    (ch.subs || []).forEach((sb) => {
      const items = (sb.items || []).filter((it) => it && it.code).map((it) => ({ kind: "item", code: it.code, he: it.he || it.en || "", en: it.en || it.he || "", unit: it.unit || "", qty: it.qty == null ? null : Number(it.qty) }));
      subs.push({ kind: "sub", code: sb.code || `${chCode}.${String(sb.s).padStart(2, "0")}`, he: sb.he || sb.en || "", en: sb.en || sb.he || "", items });
    });
    out.push({ kind: "chapter", code: chCode, he: ch.he || ch.en || "", en: ch.en || ch.he || "", subs });
  });
  return out;
}

// A sum is shown for a group only when every item in it has a quantity and
// they all share one unit. Adding metres to units would be a number with no
// meaning.
function groupSum(items, pick) {
  if (!items.length) return null;
  const unit = items[0].unit;
  let total = 0;
  for (const it of items) {
    const v = pick(it);
    if (it.unit !== unit || v == null) return null;
    total += v;
  }
  return { unit, total };
}

// ---------------------------------------------------------------- statuses
function subStatusByCode(submittals, approvals) {
  const latest = {};
  (submittals || []).forEach((r) => {
    if (!r || !r.boqCode || r.hidden) return;
    const cur = latest[r.boqCode];
    if (!cur || (Number(r.rev) || 0) > (Number(cur.rev) || 0)) latest[r.boqCode] = r;
  });
  const out = {};
  Object.keys(latest).forEach((code) => {
    const r = latest[code];
    const decision = (((approvals || {})[r.id] || {}).review || {}).decision || ((r.reviews || [])[0] || {}).decision || null;
    const d = SB_DECISIONS.find((x) => x.key === decision);
    out[code] = d ? { he: d.he, en: d.en, color: d.color } : r.sent ? { he: L.sent[0], en: L.sent[1], color: ST.pending } : { he: L.notSent[0], en: L.notSent[1], color: ST.draft };
  });
  return out;
}
function sdStatusOf(sdRows, code) {
  const v = (sdRows || {})[code];
  if (!v || !v.status) return null;
  const st = SD_STATUSES.find((x) => x.key === v.status);
  return st ? { he: st.he, en: st.en || st.he, color: st.color || ST.draft } : null;
}
const SUPPLY = { pending: ["ממתין", "Awaiting", ST.pending], partial: ["סופק חלקית", "Partly supplied", ST.info], supplied: ["סופק", "Supplied", ST.approved] };
function supplyOf(lliRows, code) {
  const v = (lliRows || {})[code];
  if (!v || !v.ordered) return null;
  const s = SUPPLY[v.status] || SUPPLY.pending;
  return { he: s[0], en: s[1], color: s[2], qtyActual: num(v.qtyActual) };
}

// ---------------------------------------------------------------- schedule
// Work days are Sunday to Thursday. Expected progress = work days passed out
// of the planned work days, rounded to a whole percent. No planned dates, no
// percentage.
const isWorkDay = (d) => d.getDay() <= 4;
function workDays(fromIso, toIso) {
  const a = new Date(fromIso + "T00:00:00"), b = new Date(toIso + "T00:00:00");
  if (isNaN(a) || isNaN(b) || b < a) return 0;
  let n = 0;
  for (let d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) if (isWorkDay(d)) n++;
  return n;
}
function expectedPct(row) {
  if (!row || !row.planStart || !row.planEnd) return null;
  const total = workDays(row.planStart, row.planEnd);
  if (!total) return null;
  const t = today();
  if (t < row.planStart) return 0;
  const upTo = t > row.planEnd ? row.planEnd : t;
  return Math.round((workDays(row.planStart, upTo) / total) * 100);
}

// ---------------------------------------------------------------- merge
// The database copy, with this screen's edits laid over it: a row's fields
// that were touched here win; history and notes are joined by id.
function mergeDocs(base, mine, touched) {
  const out = { ...blankDoc(), ...(base || {}) };
  out.rows = { ...(out.rows || {}) };
  Object.keys(touched || {}).forEach((code) => {
    const fields = touched[code];
    const row = { ...(out.rows[code] || {}) };
    Object.keys(fields).forEach((f) => { row[f] = ((mine.rows || {})[code] || {})[f]; });
    out.rows[code] = row;
  });
  ["history", "notes"].forEach((part) => {
    const merged = { ...(out[part] || {}) };
    Object.keys(mine[part] || {}).forEach((code) => {
      const have = merged[code] || [];
      const ids = new Set(have.map((x) => x.id));
      merged[code] = have.concat((mine[part][code] || []).filter((x) => !ids.has(x.id)));
    });
    out[part] = merged;
  });
  return out;
}

// ---------------------------------------------------------------- styles
const css = `
.ctl{font-family:'DM Sans','Rubik',sans-serif;color:var(--ink,#333);font-size:14px;width:100%;box-sizing:border-box}
.ctl *{box-sizing:border-box}
.ctlTop{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 10px}
.ctlTabs{display:flex;gap:6px;justify-content:center;flex:1}
.ctlTab{border:none;background:transparent;font:inherit;font-size:14px;font-weight:600;color:var(--steel,#5b5e66);padding:8px 14px;border-radius:8px;cursor:pointer;transition:background .18s}
.ctlTab:hover{background:var(--bina-hover,rgba(53,77,97,.12))}
.ctlTab.on{background:var(--bina-hover,rgba(53,77,97,.12));color:var(--bina-primary,#354d61)}
.ctlSearch{display:flex;align-items:center;gap:6px;background:#f1f3f5;border-radius:8px;padding:0 10px;height:36px;min-width:240px}
.ctlSearch input{border:none;background:transparent;font:inherit;font-size:13.5px;outline:none;width:100%}
.ctlTools{display:flex;gap:6px;align-items:center}
.ctlBtn{border:1px solid var(--line,#dadada);background:#fff;border-radius:8px;height:36px;padding:0 12px;font:inherit;font-size:13px;font-weight:600;color:var(--ink,#333);cursor:pointer}
.ctlBtn:hover{background:var(--bina-hover,rgba(53,77,97,.12))}
.ctlSave{font-size:12.5px;color:var(--mist,#9a9da5);min-width:60px;text-align:center}
.ctlErr{color:#b94a48;text-align:center;margin:8px 0;font-weight:600}
.ctlEmpty{color:var(--mist,#9a9da5);text-align:center;margin:40px 0}
.ctlWrap{max-height:calc(100vh - 260px);overflow-y:auto;overflow-x:hidden;border:1px solid var(--line,#dadada);border-radius:12px;background:#fff}
.ctlT{width:100%;border-collapse:collapse;table-layout:fixed}
.ctlT th{position:sticky;top:0;z-index:2;background:var(--bina-primary,#354d61);color:#fff;font-weight:600;font-size:13px;padding:9px 6px;border:1px solid #2d4253;text-align:center;line-height:1.25}
.ctlT td{border:1px solid #e3e3e3;padding:5px 6px;text-align:center;vertical-align:middle;font-size:13.5px;line-height:1.35;background:#fff}
.ctlT td.d{text-align:center}
.ctlT tr.ch td{background:#e9eef2;font-weight:700}
.ctlT tr.sb td{background:#f4f7f9;font-weight:600}
.ctlT tr.ch td.d,.ctlT tr.sb td.d{cursor:pointer}
.ctlT .num{font-family:'DM Sans',sans-serif;font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate}
.ctlT .code{font-family:'DM Sans',sans-serif;font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate;white-space:nowrap;font-size:12.5px}
.ctlChev{display:inline-flex;vertical-align:middle;margin-inline-end:4px;color:var(--steel,#5b5e66)}
.ctlLock{display:inline-flex;align-items:center;gap:4px;color:#6b6e75}
.ctlLock svg{opacity:.55}
.ctlIn{width:100%;border:none;background:#f1f3f5;border-radius:6px;font:inherit;font-size:13px;font-weight:400;padding:5px 6px;text-align:center;direction:ltr}
.ctlIn:focus{outline:2px solid var(--bina-accent,#9ebdc5);background:#fff}
.ctlPill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;color:#fff;white-space:nowrap}
.ctlDash{color:#b4b6bd}
.ctlGap.pos{color:#3f805d;font-weight:700}.ctlGap.neg{color:#b94a48;font-weight:700}
.ctlIco{border:none;background:transparent;cursor:pointer;color:var(--steel,#5b5e66);padding:2px;display:inline-flex;align-items:center;gap:2px;font:inherit;font-size:11.5px}
.ctlIco:hover{color:var(--bina-primary,#354d61)}
.ctlScrim{position:fixed;inset:0;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;z-index:200}
.ctlModal{background:#fff;border-radius:16px;width:min(560px,94vw);max-height:80vh;display:flex;flex-direction:column;box-shadow:0 12px 40px rgba(0,0,0,.18)}
.ctlModal h3{margin:0;padding:16px 18px 10px;font-size:18px;font-weight:600;text-align:center}
.ctlModal .sub{text-align:center;color:var(--mist,#9a9da5);font-size:12.5px;margin-top:-6px;padding:0 18px 8px}
.ctlModal .body{overflow-y:auto;padding:4px 18px 10px}
.ctlModal .foot{display:flex;justify-content:center;gap:8px;padding:12px 18px 16px}
.ctlLog{list-style:none;margin:0;padding:0}
.ctlLog li{border-bottom:1px solid #eee;padding:8px 2px;font-size:13.5px}
.ctlLog .meta{color:var(--mist,#9a9da5);font-size:12px;margin-top:2px}
.ctlNoteIn{width:100%;min-height:70px;border:none;background:#f1f3f5;border-radius:8px;font:inherit;padding:8px;resize:vertical}
.ctlPrimary{background:var(--bina-primary,#354d61);color:#fff;border-color:var(--bina-primary,#354d61)}
.ctlPrimary:hover{background:#2d4253}
`;

// ---------------------------------------------------------------- columns
// Each tab is a list of columns; a column knows how to draw an item row and,
// where it means something, a group row.
function columnsFor(tab) {
  const base = ["code", "desc", "unit"];
  if (tab === "qty") return base.concat(["qtyBoq", "qtyLli", "qtyPmo", "qtyGap", "notes"]);
  if (tab === "appr") return base.concat(["sub", "sd", "supply", "notes"]);
  if (tab === "sched") return ["code", "desc", "planStart", "planEnd", "actStart", "actEnd", "progress", "expected", "gap", "notes"];
  return base.concat(["qtyBoq", "qtyPmo", "sub", "sd", "supply", "progress", "notes"]);
}
const WIDTH = { code: 96, desc: null, unit: 60, qtyBoq: 104, qtyLli: 110, qtyPmo: 104, qtyGap: 104, sub: 150, sd: 150, supply: 120, planStart: 128, planEnd: 128, actStart: 128, actEnd: 128, progress: 100, expected: 96, gap: 76, notes: 84 };

export function ControlTable({ projectId, projectName, currentEmail, isRTL = true, boqData, lliRows, sdRows, submittals, submittalApprovals }) {
  const he = isRTL !== false;
  const t = (k) => tr(L[k], he);
  const [doc, setDoc] = useState(null);
  const [loadedFor, setLoadedFor] = useState(null);
  const [err, setErr] = useState("");
  const [saveState, setSaveState] = useState("");
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  const [shut, setShut] = useState({});             // chapter / sub code -> closed
  const [noteFor, setNoteFor] = useState(null);     // code
  const [histFor, setHistFor] = useState(null);     // code
  const [noteText, setNoteText] = useState("");
  const docRef = useRef(null); docRef.current = doc;
  const touchedRef = useRef({});
  const dirtyRef = useRef(false);
  const runRef = useRef(0);
  const timerRef = useRef(null);

  const tree = useMemo(() => buildTree(boqData), [boqData]);
  const subMap = useMemo(() => subStatusByCode(submittals, submittalApprovals), [submittals, submittalApprovals]);

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let off = false;
    setDoc(null); setLoadedFor(null); setErr(""); dirtyRef.current = false; touchedRef.current = {};
    (async () => {
      const { data: row, error } = await supabase.from("app_state").select("value").eq("key", KEY(projectId)).maybeSingle();
      if (off) return;
      if (error) { console.warn("[control] load failed", error); setErr(t("loadFail") + (error.message || "")); return; }
      const d = { ...blankDoc(), ...((row && row.value) || {}) };
      console.info("[control] loaded", projectId, Object.keys(d.rows || {}).length);
      setDoc(d); setLoadedFor(projectId);
    })();
    return () => { off = true; };
  }, [projectId]);

  // ---------------------------------------------------------------- save
  const saveNow = async () => {
    clearTimeout(timerRef.current);
    if (!dirtyRef.current || loadedFor !== projectId || !docRef.current) return;
    const run = ++runRef.current;
    const mine = docRef.current;
    const touched = touchedRef.current;
    dirtyRef.current = false; touchedRef.current = {};
    setSaveState("saving");
    let error = null, merged = null;
    for (let attempt = 0; attempt < 4 && !merged && !error; attempt++) {
      const { data: row, error: rerr } = await supabase.from("app_state").select("value, updated_at").eq("key", KEY(projectId)).maybeSingle();
      if (rerr) { error = rerr; break; }
      const next = mergeDocs(row ? row.value : null, mine, touched);
      const stamp = new Date().toISOString();
      const res = row
        ? await supabase.from("app_state").update({ value: next, updated_at: stamp }).eq("key", KEY(projectId)).eq("updated_at", row.updated_at).select("key")
        : await supabase.from("app_state").insert({ key: KEY(projectId), value: next, updated_at: stamp }).select("key");
      if (res.error) { if (!row && /duplicate/i.test(res.error.message || "")) continue; error = res.error; break; }
      if (res.data && res.data.length) merged = next;
    }
    if (run !== runRef.current) return;
    if (error || !merged) {
      console.warn("[control] save failed", error);
      // Put back what was not written, so the next try carries it.
      Object.keys(touched).forEach((c) => { touchedRef.current[c] = { ...(touched[c] || {}), ...(touchedRef.current[c] || {}) }; });
      dirtyRef.current = true;
      setSaveState(""); setErr(t("saveFail") + ((error && error.message) || ""));
      return;
    }
    if (!dirtyRef.current) { docRef.current = merged; setDoc(merged); }
    setErr(""); setSaveState("saved");
    setTimeout(() => setSaveState((s) => (s === "saved" ? "" : s)), 2200);
  };
  const saveRef = useRef(saveNow); saveRef.current = saveNow;
  useEffect(() => () => { if (dirtyRef.current) saveRef.current(); }, []);
  const schedule = () => { clearTimeout(timerRef.current); timerRef.current = setTimeout(() => saveRef.current(), 900); };

  // One field of one row. Every change leaves a line in the history.
  const setField = (code, f, raw) => {
    const value = raw === "" ? null : raw;
    setDoc((cur) => {
      if (!cur) return cur;
      const next = { ...cur, rows: { ...cur.rows }, history: { ...cur.history } };
      const row = { ...(next.rows[code] || {}) };
      const from = row[f] == null ? null : row[f];
      if (from === value) return cur;
      row[f] = value;
      next.rows[code] = row;
      next.history[code] = (next.history[code] || []).concat([{ id: uid(), f, from, to: value, at: new Date().toISOString(), by: currentEmail || "" }]);
      touchedRef.current[code] = { ...(touchedRef.current[code] || {}), [f]: true };
      dirtyRef.current = true;
      docRef.current = next;
      return next;
    });
    schedule();
  };
  const addNote = (code, text) => {
    const tx = String(text || "").trim();
    if (!tx) return;
    setDoc((cur) => {
      const next = { ...cur, notes: { ...cur.notes } };
      next.notes[code] = (next.notes[code] || []).concat([{ id: uid(), t: tx, at: new Date().toISOString(), by: currentEmail || "" }]);
      dirtyRef.current = true;
      docRef.current = next;
      return next;
    });
    schedule();
  };

  // ---------------------------------------------------------------- filter
  const ql = q.trim().toLowerCase();
  const hit = (n) => !ql || String(n.code).toLowerCase().includes(ql) || String(n.he).toLowerCase().includes(ql) || String(n.en).toLowerCase().includes(ql);
  const view = useMemo(() => tree.map((ch) => {
    const subs = ch.subs.map((sb) => {
      const items = hit(ch) || hit(sb) ? sb.items : sb.items.filter(hit);
      return { ...sb, items };
    }).filter((sb) => !ql || sb.items.length || hit(sb) || hit(ch));
    return { ...ch, subs };
  }).filter((ch) => !ql || ch.subs.length || hit(ch)), [tree, ql]);

  if (err && !doc) return html`<div className="ctl" dir=${he ? "rtl" : "ltr"}><style>${css}</style><p className="ctlErr">${err}</p></div>`;
  if (!doc) return html`<div className="ctl" dir=${he ? "rtl" : "ltr"}><style>${css}</style><p className="ctlEmpty">${t("loading")}</p></div>`;

  const cols = columnsFor(tab);
  const rowOf = (code) => (doc.rows || {})[code] || {};
  const name = (n) => (he ? n.he || n.en : n.en || n.he);
  const dash = html`<span className="ctlDash">—</span>`;
  const pill = (s) => (s ? html`<span className="ctlPill" style=${{ background: s.color }}>${he ? s.he : s.en}</span>` : dash);
  const pctIn = (code) => html`<input className="ctlIn" type="number" min="0" max="100" step="1" value=${rowOf(code).progress ?? ""}
      onChange=${(e) => { const v = e.target.value; if (v === "") return setField(code, "progress", ""); const n = Math.max(0, Math.min(100, Math.round(Number(v)))); setField(code, "progress", isFinite(n) ? n : ""); }} />`;
  const dateIn = (code, f) => html`<input className="ctlIn" type="date" value=${rowOf(code)[f] || ""} onChange=${(e) => setField(code, f, e.target.value)} />`;
  const noteBtns = (code) => {
    const n = ((doc.notes || {})[code] || []).length;
    const h = ((doc.history || {})[code] || []).length;
    return html`<span>
      <button type="button" className="ctlIco" title=${t("notes")} onClick=${() => { setNoteFor(code); setNoteText(""); }}><${MessageSquarePlus} size=${16} strokeWidth=${1.75} />${n ? html`<span className="num">${n}</span>` : null}</button>
      ${h ? html`<button type="button" className="ctlIco" title=${t("hist")} onClick=${() => setHistFor(code)}><${History} size=${16} strokeWidth=${1.75} /></button>` : null}
    </span>`;
  };
  const schedCells = (code) => {
    const r = rowOf(code);
    const exp = expectedPct(r);
    const act = r.progress == null ? null : Number(r.progress);
    const gap = exp == null || act == null ? null : act - exp;
    return {
      planStart: dateIn(code, "planStart"), planEnd: dateIn(code, "planEnd"),
      actStart: dateIn(code, "actStart"), actEnd: dateIn(code, "actEnd"),
      progress: pctIn(code),
      expected: exp == null ? dash : html`<span className="num">${exp}%</span>`,
      gap: gap == null ? dash : html`<span className=${"num ctlGap " + (gap >= 0 ? "pos" : "neg")}>${gap > 0 ? "+" : ""}${gap}</span>`,
    };
  };

  const itemCells = (it) => {
    const r = rowOf(it.code);
    const sup = supplyOf(lliRows, it.code);
    const pmo = num(r.pmoQty);
    const gap = pmo == null || it.qty == null ? null : pmo - it.qty;
    return {
      code: html`<span className="code">${it.code}</span>`,
      desc: name(it),
      unit: it.unit || "",
      qtyBoq: it.qty == null ? dash : html`<span className="ctlLock" title=${t("locked")}><${Lock} size=${12} /><span className="num">${fmtNum(it.qty)}</span></span>`,
      qtyLli: sup && sup.qtyActual != null ? html`<span className="num">${fmtNum(sup.qtyActual)}</span>` : dash,
      qtyPmo: html`<input className="ctlIn" inputMode="decimal" value=${r.pmoQty ?? ""} onChange=${(e) => setField(it.code, "pmoQty", e.target.value.replace(/[^\d.\-]/g, ""))} />`,
      qtyGap: gap == null ? dash : html`<span className=${"num ctlGap " + (gap === 0 ? "" : gap > 0 ? "pos" : "neg")}>${gap > 0 ? "+" : ""}${fmtNum(gap)}</span>`,
      sub: pill(subMap[it.code]),
      sd: pill(sdStatusOf(sdRows, it.code)),
      supply: pill(sup),
      notes: noteBtns(it.code),
      ...(tab === "sched" ? schedCells(it.code) : { progress: pctIn(it.code) }),
    };
  };
  const groupCells = (g, items) => {
    const sumBoq = groupSum(items, (it) => it.qty);
    const sumPmo = groupSum(items, (it) => num(rowOf(it.code).pmoQty));
    const chev = shut[g.code] ? (he ? ChevronLeft : ChevronRight) : ChevronDown;
    return {
      code: html`<span className="code">${g.code}</span>`,
      desc: html`<span><span className="ctlChev"><${chev} size=${15} /></span>${name(g)}</span>`,
      unit: sumBoq ? sumBoq.unit : "",
      qtyBoq: sumBoq ? html`<span className="num">${fmtNum(sumBoq.total)}</span>` : "",
      qtyPmo: sumPmo ? html`<span className="num">${fmtNum(sumPmo.total)}</span>` : "",
      notes: noteBtns(g.code),
      ...(tab === "sched" ? schedCells(g.code) : (tab === "all" ? { progress: pctIn(g.code) } : {})),
    };
  };
  const tr_ = (key, cls, cells, onHead) => html`<tr key=${key} className=${cls}>
    ${cols.map((c) => html`<td key=${c} className=${c === "desc" ? "d" : ""} onClick=${c === "desc" && onHead ? onHead : undefined}>${cells[c] ?? ""}</td>`)}
  </tr>`;
  const toggle = (code) => setShut((s) => ({ ...s, [code]: !s[code] }));
  const allCodes = () => { const o = {}; tree.forEach((ch) => { o[ch.code] = true; ch.subs.forEach((sb) => { o[sb.code] = true; }); }); return o; };

  const rows = [];
  view.forEach((ch) => {
    const chItems = ch.subs.flatMap((sb) => sb.items);
    rows.push(tr_("c" + ch.code, "ch", groupCells(ch, chItems), () => toggle(ch.code)));
    if (shut[ch.code] && !ql) return;
    ch.subs.forEach((sb) => {
      rows.push(tr_("s" + sb.code, "sb", groupCells(sb, sb.items), () => toggle(sb.code)));
      if (shut[sb.code] && !ql) return;
      sb.items.forEach((it) => rows.push(tr_("i" + it.code, "it", itemCells(it))));
    });
  });

  const labelOf = (c) => tr(L[c], he);
  const histList = histFor ? ((doc.history || {})[histFor] || []).slice().reverse() : [];
  const noteList = noteFor ? ((doc.notes || {})[noteFor] || []).slice().reverse() : [];
  const showVal = (f, v) => (v == null || v === "" ? "—" : f.indexOf("plan") === 0 || f.indexOf("act") === 0 ? fmtDate(v) : f === "progress" ? v + "%" : fmtNum(v));

  return html`<div className="ctl" dir=${he ? "rtl" : "ltr"}><style>${css}</style>
    <div className="ctlTop">
      <div className="ctlSearch"><${Search} size=${16} strokeWidth=${1.75} /><input value=${q} placeholder=${t("search")} onChange=${(e) => setQ(e.target.value)} /></div>
      <div className="ctlTabs">
        ${Object.keys(L.tabs).map((k) => html`<button key=${k} type="button" className=${"ctlTab " + (tab === k ? "on" : "")} onClick=${() => setTab(k)}>${tr(L.tabs[k], he)}</button>`)}
      </div>
      <div className="ctlTools">
        <span className="ctlSave">${saveState === "saving" ? t("saving") : saveState === "saved" ? t("saved") + " ✓" : ""}</span>
        <button type="button" className="ctlBtn" onClick=${() => setShut({})}>${t("openAll")}</button>
        <button type="button" className="ctlBtn" onClick=${() => setShut(allCodes())}>${t("closeAll")}</button>
      </div>
    </div>
    ${err ? html`<p className="ctlErr">${err}</p>` : null}
    ${!tree.length ? html`<p className="ctlEmpty">${t("noBoq")}</p>` : html`
    <div className="ctlWrap">
      <table className="ctlT">
        <colgroup>${cols.map((c) => html`<col key=${c} style=${WIDTH[c] ? { width: WIDTH[c] } : undefined} />`)}</colgroup>
        <thead><tr>${cols.map((c) => html`<th key=${c}>${labelOf(c)}</th>`)}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`}
    ${noteFor ? html`<div className="ctlScrim" onClick=${() => setNoteFor(null)}>
      <div className="ctlModal" onClick=${(e) => e.stopPropagation()}>
        <h3>${t("notes")}</h3><div className="sub code">${noteFor}</div>
        <div className="body">
          ${noteList.length ? html`<ul className="ctlLog">${noteList.map((n) => html`<li key=${n.id}>${n.t}<div className="meta">${fmtStamp(n.at)}${n.by ? " · " + n.by : ""}</div></li>`)}</ul>` : html`<p className="ctlEmpty">${t("noteEmpty")}</p>`}
          <textarea className="ctlNoteIn" value=${noteText} placeholder=${t("noteAdd")} onChange=${(e) => setNoteText(e.target.value)}></textarea>
        </div>
        <div className="foot">
          <button type="button" className="ctlBtn ctlPrimary" onClick=${() => { addNote(noteFor, noteText); setNoteText(""); }}>${t("add")}</button>
          <button type="button" className="ctlBtn" onClick=${() => setNoteFor(null)}>${t("close")}</button>
        </div>
      </div></div>` : null}
    ${histFor ? html`<div className="ctlScrim" onClick=${() => setHistFor(null)}>
      <div className="ctlModal" onClick=${(e) => e.stopPropagation()}>
        <h3>${t("hist")}</h3><div className="sub code">${histFor}</div>
        <div className="body">
          ${histList.length ? html`<ul className="ctlLog">${histList.map((h) => html`<li key=${h.id}><b>${tr(L.fields[h.f], he) || h.f}</b>: <span className="num">${showVal(h.f, h.from)}</span> ${he ? "←" : "→"} <span className="num">${showVal(h.f, h.to)}</span><div className="meta">${fmtStamp(h.at)}${h.by ? " · " + h.by : ""}</div></li>`)}</ul>` : html`<p className="ctlEmpty">${t("histEmpty")}</p>`}
        </div>
        <div className="foot"><button type="button" className="ctlBtn" onClick=${() => setHistFor(null)}>${t("close")}</button></div>
      </div></div>` : null}
  </div>`;
}
