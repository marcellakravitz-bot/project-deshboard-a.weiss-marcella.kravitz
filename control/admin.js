// =============================================================================
//  control/admin.js — טבלת שליטה (control table). A. Weiss dashboard
//  control build 2 · 21.12.2026 (site: build 361)
//
//  Her decisions (21.12.2026):
//    • a cube of its own that READS what the project already has: the bill of
//      quantities she uploads in the project settings, and the SUB / SD /
//      supply statuses of the Item Tracker. No folder, no second import, and
//      nothing here ever writes to the BOQ or to the Item Tracker.
//    • version 1 (approved): tabs הכל · כמויות · אישורים · לו״ז.
//    • version 2: the nine tabs of the BiNA control table, in BiNA's order
//      (bina-platform, control_table.module.json and the D-020 spec):
//        הכל · כללי · כמויות · אישורים · הזמנות · שינויים · בקרה תקציבית ·
//        לו״ז פרויקט · מסירה
//      In Hebrew הכל sits at the far right and מסירה at the far left; in
//      English the order flips with the page direction.
//
//  BiNA rules kept here:
//    • identity columns (commands, item no., description) stay in every tab;
//    • a coloured band, centred over the columns of each group, in the tab's
//      own tint; the cells under it carry a light wash of the same tint;
//    • groups are closed by default and open right under their row;
//    • contract values come from the BOQ and are shown locked (quantity,
//      unit price); nothing typed here overwrites them;
//    • a missing value is not zero: a sum is shown only from values that
//      exist, and says so when some are missing; quantities in different
//      units are never added;
//    • change orders (VO) are rows of their own, yellow, at the end of each
//      chapter, added with +; their amounts are never added into the BOQ
//      sums. No VAT anywhere;
//    • handover is managed on chapter (and sub-chapter) rows, never per BOQ
//      line, and has no percentage column;
//    • every edited field leaves a line in the history (who, when, from, to).
//
//  Storage: app_state key "project-control:<projectId>", value
//    { v: 2,
//      rows:    { <code>: { short, supplier, planQty, pmoQty, plannedCost, actualCost,
//                           planStart, planEnd, updStart, updEnd, actStart,
//                           actEnd, progress, hoOm, hoAsMade, hoWarranty,
//                           hoContractor, hoDesigners } },
//      orders:  { <id>: { id, code, no, date, delivery, supplierDate, qty, removed } },
//      vos:     { <id>: { id, ch, no, desc, reqDate, subDate, reqAmt, apprAmt,
//                         status, apprDate, removed } },
//      history: { <code | "order:<id>" | "vo:<id>">: [ { id, f, from, to, at, by } ] },
//      notes:   { <code>: [ { id, t, at, by } ] } }
//  A version 1 document reads as is (it only has rows, history and notes).
//  Administrator only (the cube is admin-only, and app_state RLS lets only
//  the administrator write a key the main save loop does not own).
//  Saving follows the tasks module: what was edited, merged over what is in
//  the database, guarded by updated_at; a run that was overtaken stops.
// =============================================================================
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import htm from "https://esm.sh/htm@3.1.1";
import {
  ChevronDown, ChevronLeft, ChevronRight, History, MessageSquarePlus, Search, Lock, Plus, Trash2,
  LayoutGrid, Info, Ruler, Star, BadgeCheck, ShoppingCart, FilePen, Wallet, CalendarDays, KeyRound,
} from "lucide-react";
import { supabase, SB_DECISIONS, SD_STATUSES, sbStatusOf, sdApprovalOf } from "../sign.js";

const html = htm.bind(React.createElement);
export const CONTROL_BUILD = "control build 2 · 21.12.2026";
if (typeof console !== "undefined") console.info(CONTROL_BUILD);

const KEY = (pid) => "project-control:" + pid;
const uid = () => `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const fmtDate = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
const fmtStamp = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${fmtDate(iso)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const num = (v) => { if (v === "" || v == null) return null; const n = Number(String(v).replace(/[^\d.\-]/g, "")); return isFinite(n) ? n : null; };
const fmtNum = (v) => (v == null || v === "" ? "" : Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 }));
const fmtMoney = (v) => (v == null || v === "" ? "" : "₪" + Number(v).toLocaleString("en-US", { maximumFractionDigits: 0 }));
const blankDoc = () => ({ v: 2, rows: {}, orders: {}, vos: {}, history: {}, notes: {} });
const PARTS = ["rows", "orders", "vos", "splits"];

// The fixed BiNA status colours.
const ST = { approved: "#3f805d", pending: "#c68d35", rejected: "#b94a48", action: "#d97736", info: "#46779d", draft: "#919191" };

// The nine tabs, their icon and their tint (D-020, section 6).
const TABS = [
  { key: "all", icon: LayoutGrid, color: "#6b7280", label: ["הכל", "All"] },
  { key: "general", icon: Info, color: "#c2577f", label: ["כללי", "General"] },
  { key: "qty", icon: Ruler, color: "#2a8a8a", label: ["כמויות", "Quantities"] },
  { key: "appr", icon: BadgeCheck, color: "#3f805d", label: ["אישורים", "Approvals"] },
  { key: "orders", icon: ShoppingCart, color: "#d97736", label: ["הזמנות", "Orders"] },
  { key: "changes", icon: FilePen, color: "#b94a5c", label: ["שינויים", "VO / Changes"] },
  { key: "budget", icon: Wallet, color: "#b8913a", label: ["בקרה תקציבית", "Budget control"] },
  { key: "sched", icon: CalendarDays, color: "#46779d", label: ["לו״ז פרויקט", "Schedule"] },
  { key: "handover", icon: KeyRound, color: "#6b7a3a", label: ["מסירה", "Handover"] },
];
const TAB = Object.fromEntries(TABS.map((x) => [x.key, x]));

const L = {
  code: ["מס׳ סעיף", "Item no."], mark: ["אפיון", "Type mark"], desc: ["תיאור", "Description"], img: ["תמונה", "Image"], cmd: ["", ""], unit: ["יח׳", "Unit"],
  supplier: ["ספק / קבלן נבחר", "Selected supplier / contractor"],
  qtyBoq: ["BOQ", "BOQ"], planQty: ["כמות תוכנית", "Drawing qty"], qtyPmo: ["כמות PMO", "PMO qty"], qtyGap: ["פער", "Gap"],
  sub: ["SUB", "SUB"], sd: ["SD", "SD"], supply: ["אספקה (Item Tracker)", "Supply (Item Tracker)"],
  oNo: ["מס׳ הזמנה", "Order no."], oDate: ["תאריך ביצוע הזמנה", "Order date"], oDelivery: ["תאריך אספקה לפי הזמנה", "Delivery date per order"],
  oSupplier: ["עדכון תאריך אספקה לפי ספק", "Supplier's updated delivery"], oQty: ["כמות מוזמנת", "Ordered qty"],
  vNo: ["מס׳ VO", "VO no."], vReq: ["תאריך דרישה", "Request date"], vSub: ["תאריך הגשה", "Submission date"],
  vReqAmt: ["סכום מבוקש", "Requested amount"], vApprAmt: ["סכום מאושר", "Approved amount"], vStatus: ["סטטוס", "Status"], vApprDate: ["תאריך אישור", "Approval date"],
  price: ["מחיר BOQ", "BOQ price"], boqTotal: ["סה״כ BOQ", "BOQ total"], plannedCost: ["עלות מתוכננת", "Planned cost"], actualCost: ["עלות בפועל", "Actual cost"], budgetGap: ["בקרה תקציבית", "Budget control"],
  planStart: ["התחלה", "Start"], planEnd: ["סיום", "Finish"], updStart: ["התחלה", "Start"], updEnd: ["סיום", "Finish"], actStart: ["התחלה", "Start"], actEnd: ["סיום", "Finish"],
  expected: ["צפוי %", "Expected %"], progress: ["בפועל %", "Actual %"], gap: ["פער", "Gap"],
  hoOm: ["תיק מתקן", "O&M manual"], hoAsMade: ["As Made", "As Made"], hoWarranty: ["אחריות", "Warranty"], hoContractor: ["אישור ביצוע קבלן", "Contractor sign-off"], hoDesigners: ["אישור מתכננים", "Designers' sign-off"],
  notes: ["הערות", "Notes"], hist: ["היסטוריה", "History"],
  search: ["חיפוש סעיף או תיאור", "Search item or description"],
  noBoq: ["לפרויקט הזה עוד לא הועלה כתב כמויות. מעלים אותו בהגדרות הפרויקט, והטבלה נבנית ממנו.", "No bill of quantities yet. Upload it in the project settings and the table is built from it."],
  noPrice: ["בכתב הכמויות השמור אין מחירים. כדי לראות מחיר BOQ וסה״כ, מעלים שוב את קובץ כתב הכמויות בהגדרות הפרויקט.", "The saved BOQ has no prices. Upload the BOQ file again in the project settings to see BOQ price and total."],
  loading: ["טוען…", "Loading…"], saving: ["שומר…", "Saving…"], saved: ["נשמר", "Saved"],
  saveFail: ["השמירה נכשלה: ", "Save failed: "], loadFail: ["טעינת טבלת השליטה נכשלה: ", "Loading the control table failed: "],
  notSent: ["טרם נשלח", "Not sent"], sent: ["נשלח, ממתין", "Sent, pending"],
  noteAdd: ["הוספת הערה", "Add note"], noteEmpty: ["אין הערות עדיין", "No notes yet"], histEmpty: ["אין שינויים עדיין", "No changes yet"],
  close: ["סגירה", "Close"], add: ["הוספה", "Add"],
  locked: ["מכתב הכמויות, לא ניתן לעריכה", "From the BOQ, not editable"],
  lockedDelivery: ["התאריך המקורי נשמר ולא נדרס. שינוי מועד נרשם בעמודת העדכון.", "The original date is kept. A new date goes in the update column."],
  inherited: ["עובר מהקבוצה. אפשר לכתוב ספק אחר לסעיף הזה.", "From the group. Type another supplier to override."],
  openAll: ["פתיחת הכל", "Open all"], closeAll: ["סגירת הכל", "Close all"],
  notesGroup: ["הערות", "Notes"],
  addOrder: ["הוספת הזמנה", "Add order"], addVo: ["הוספת הוראת שינוי", "Add change order"], voRow: ["הוראות שינוי", "Change orders"],
  starTitle: ["Submittal ללא מספר סעיף", "Submittal without a line number"], starVo: ["הוראת שינוי, בלי מספר עדיין", "Change order, no number yet"],
  starNote: ["הערה שנכתבה בהפקת ה-Submittal", "Note written when the submittal was made"], noNote: ["לא נכתבה הערה.", "No note was written."],
  fullDesc: ["לחיצה מציגה את הסעיף המלא מכתב הכמויות", "Click to see the full BOQ line"],
  fullTitle: ["הסעיף המלא מכתב הכמויות", "The full BOQ line"],
  newSub: ["יצירת Submittal לסעיף", "Create a submittal for this line"],
  cancel: ["סימון כסעיף שבוטל", "Mark the line as cancelled"], uncancel: ["ביטול הסימון: הסעיף פעיל", "Unmark: the line is active"],
  cancelled: ["סעיף בוטל", "Cancelled line"],
  marks: ["אפיונים", "types"], lines: ["סעיפים", "lines"], splitSum: ["סכום האפיונים", "Sum of the types"], splitQty: ["כמות לאפיון", "Quantity of this type"],
  linkedSub: ["Submittals בסעיף", "Submittals on this line"], linkedSd: ["SD בסעיף", "SD on this line"],
  linkAdd: ["שיוך Submittal נוסף…", "Link another submittal…"], linkAddSd: ["שיוך SD נוסף…", "Link another SD…"],
  linkOwn: ["משויך מהטופס", "Linked from the form"], linkNone: ["אין שיוך.", "Nothing linked."], unlink: ["הסרת שיוך", "Unlink"],
  linkHint: ["אפשר לשייך כמה הגשות לאותו סעיף, למשל כמה גוונים מאותה כמות.", "Several submittals can share one line, e.g. several colours of the same quantity."], boqHe: ["עברית", "Hebrew"], boqEn: ["אנגלית", "English"],
  shortLbl: ["תיאור מקוצר בטבלת השליטה", "Short description in the control table"],
  shortHint: ["ריק = התיאור ממעקב הפריטים, ואם אין, מכתב הכמויות", "Empty = the Item Tracker wording, else the BOQ text"],
  remove: ["הסרה", "Remove"], removeAsk: ["להסיר את השורה? היא נשמרת בהיסטוריה ולא נמחקת מהמסד.", "Remove this row? It is kept in the history, not deleted."],
  orderOf: ["הזמנה", "Order"], partial: ["חלקי", "partial"],
  g: {
    general: ["כללי", "General"], qty: ["כמויות", "Quantities"], appr: ["אישורים", "Approvals"], orders: ["הזמנות", "Orders"],
    changes: ["שינויים (ללא מע״מ)", "Changes (no VAT)"], budget: ["בקרה תקציבית (ללא מע״מ)", "Budget control (no VAT)"],
    plan: ["מתוכנן", "Planned"], upd: ["מעודכן", "Updated"], act: ["בפועל", "Actual"], prog: ["התקדמות", "Progress"], handover: ["מסירה", "Handover"],
  },
  fields: {
    supplier: ["ספק / קבלן", "Supplier"], short: ["תיאור מקוצר", "Short description"], planQty: ["כמות תוכנית", "Drawing qty"], pmoQty: ["כמות PMO", "PMO qty"],
    plannedCost: ["עלות מתוכננת", "Planned cost"], actualCost: ["עלות בפועל", "Actual cost"],
    planStart: ["התחלה מתוכננת", "Planned start"], planEnd: ["סיום מתוכנן", "Planned finish"],
    updStart: ["התחלה מעודכנת", "Updated start"], updEnd: ["סיום מעודכן", "Updated finish"],
    actStart: ["התחלה בפועל", "Actual start"], actEnd: ["סיום בפועל", "Actual finish"], progress: ["התקדמות בפועל", "Actual progress"],
    hoOm: ["תיק מתקן", "O&M manual"], hoAsMade: ["As Made", "As Made"], hoWarranty: ["אחריות", "Warranty"], hoContractor: ["אישור ביצוע קבלן", "Contractor sign-off"], hoDesigners: ["אישור מתכננים", "Designers' sign-off"],
    no: ["מספר", "Number"], date: ["תאריך הזמנה", "Order date"], delivery: ["תאריך אספקה לפי הזמנה", "Delivery per order"], supplierDate: ["תאריך אספקה לפי ספק", "Supplier's delivery date"], qty: ["כמות", "Quantity"],
    reqDate: ["תאריך דרישה", "Request date"], subDate: ["תאריך הגשה", "Submission date"], reqAmt: ["סכום מבוקש", "Requested amount"], apprAmt: ["סכום מאושר", "Approved amount"],
    status: ["סטטוס", "Status"], apprDate: ["תאריך אישור", "Approval date"], removed: ["הוסר", "Removed"],
  },
};
const tr = (pair, he) => (Array.isArray(pair) ? (he ? pair[0] : pair[1]) : "");

const VO_STATUS = [
  { key: "submitted", he: "הוגש", en: "Submitted", color: ST.info },
  { key: "in_review", he: "בבדיקה", en: "In review", color: ST.pending },
  { key: "approved", he: "אושר", en: "Approved", color: ST.approved },
  { key: "partly_approved", he: "אושר חלקית", en: "Partly approved", color: ST.action },
  { key: "rejected", he: "נדחה", en: "Rejected", color: ST.rejected },
];
const HO_STATUS = [
  { key: "required", he: "נדרש", en: "Required", color: ST.pending },
  { key: "partial", he: "התקבל חלקית", en: "Partly received", color: ST.action },
  { key: "received", he: "התקבל", en: "Received", color: ST.approved },
  { key: "not_required", he: "לא נדרש", en: "Not required", color: ST.draft },
];
const HO_FIELDS = ["hoOm", "hoAsMade", "hoWarranty", "hoContractor", "hoDesigners"];
const DATE_FIELDS = new Set(["planStart", "planEnd", "updStart", "updEnd", "actStart", "actEnd", "date", "delivery", "supplierDate", "reqDate", "subDate", "apprDate"]);
const MONEY_FIELDS = new Set(["plannedCost", "actualCost", "reqAmt", "apprAmt"]);

// ---------------------------------------------------------------- the tree
// The BOQ tree as the dashboard keeps it: chapters > subs > items, each item
// { code "CC.SS.IIII", he, en, unit, qty, price? }.
function buildTree(boqData) {
  const out = [];
  ((boqData && boqData.chapters) || []).forEach((ch) => {
    const chCode = ch.code || String(ch.c).padStart(2, "0");
    const subs = [];
    (ch.subs || []).forEach((sb) => {
      const all = (sb.items || []).filter((it) => it && it.code).map((it) => ({
        kind: "item", code: it.code, he: it.he || it.en || "", en: it.en || it.he || "", unit: it.unit || "",
        qty: it.qty == null || it.qty === "" ? null : Number(it.qty),
        price: it.price == null || it.price === "" ? null : Number(it.price),
      }));
      // Her rule (21.12.2026): the BOQ's note lines (unit "הערה") are a
      // sub-group of their own, "הערות", not work items: no quantities, no
      // approvals, never counted in a total.
      const isNote = (it) => /^הער/.test(String(it.unit).trim()) || /^notes?$/i.test(String(it.unit).trim());
      const items = all.filter((it) => !isNote(it));
      const notes = all.filter(isNote);
      const sbCode = sb.code || `${chCode}.${String(sb.s).padStart(2, "0")}`;
      const sbHe = sb.he || sb.en || "";
      subs.push({ kind: "sub", code: sbCode, he: sbHe, en: sb.en || sb.he || "", items, notes, groups: familyGroups(items, sbCode, sbHe) });
    });
    out.push({ kind: "chapter", code: chCode, he: ch.he || ch.en || "", en: ch.en || ch.he || "", subs });
  });
  return out;
}

// Product families (D-020 4, her rule 21.12.2026): inside a sub-chapter, the
// same product repeated in several sizes, diameters or colours is one
// sub-group with its lines under it. A line "כנ״ל" belongs to the line before
// it; other lines join by the first words of their description (the words
// before a size, model or maker), with the same unit. A family of one line is
// no group, and a family named like its sub-chapter adds nothing.
const FAM_STOP = new Set(["בקוטר", "בקטרים", "בקטר", "קוטר", "במידות", "במידה", "מדגם", "דגם", "מסוג", "מטיפוס", "בגובה", "בעובי", "ברוחב", "באורך",
  "כדוגמת", "דמוי", "תוצרת", "מתוצרת", "בשיווק", "במחיר", "לבחירת", "לארון", "עם", "בגמר", "בגוון", "כולל", "לרבות", "עבור", "או", "אך", "של", "מק\"ט", "מק״ט"]);
const SAME = /כנ["״']ל/;
const FAM_GENERIC = new Set(["תוספת", "פירוק", "התקנה", "אספקה", "הספקה", "תיקון", "ביצוע", "הכנה", "השלמת", "חיבור"]);
function famWords(text, max) {
  let t = String(text || "").split(/[,،;:(]/)[0];
  t = t.replace(/(\p{L})["״'](\p{L})/gu, "$1״$2").replace(/[*"'“”]/g, " ").replace(/^\s*-+/, " ")
    .replace(/^\s*(אספקה|הספקה)\s+והתקנה\s+(של\s+)?/, " ");
  const out = [];
  for (const w of t.split(/\s+/).filter(Boolean)) {
    if (FAM_STOP.has(w) || /\d/.test(w) || SAME.test(w)) break;
    out.push(w.replace(/-+$/, ""));
    if (out.length === (max || 3)) break;
  }
  return out;
}
// Her rule (21.12.2026): under a sub-chapter the sub-groups are kinds of
// item, e.g. under "מערכת ספרינקלרים": מתזים, צנרת. A line whose first word
// names a known kind joins that kind whatever its size, model or material;
// any other line joins the lines that start with the same words.
const TYPES = [
  ["מתזים", ["ספרינקלר", "ספרינקלרים", "מתז", "מתזים", "ראש מתז", "ראשי מתז"]],
  ["צנרת", ["צנרת", "צינור", "צינורות", "צנור", "צנורות"]],
  ["כבלים", ["כבל", "כבלי", "כבלים"]],
  ["מוליכים", ["מוליך", "מוליכי", "מוליכים"]],
  ["מגופים", ["מגוף", "מגופי", "מגופים"]],
  ["שסתומים", ["שסתום", "שסתומי", "שסתומים"]],
  ["ברזים", ["ברז", "ברזי", "ברזים"]],
  ["כיורים", ["כיור", "כיורי", "כיורים"]],
  ["מפזרים", ["מפזר", "מפזרי", "מפזרים"]],
  ["תריסים", ["תריס", "תריסי", "תריסים"]],
  ["וילונות", ["וילון", "וילונות"]],
  ["מסננים", ["מסנן", "מסנני", "מסננים"]],
];
function typeOf(words) {
  const two = words.slice(0, 2).join(" ");
  for (const [name, list] of TYPES) if (list.includes(two) || list.includes(words[0])) return name;
  return null;
}
function familyGroups(items, sbCode, sbName) {
  const byKey = new Map();
  let lastKey = null;
  items.forEach((it) => {
    // A line the BOQ itself cancelled ("בוטל") belongs to no family.
    if (/^\s*\**\s*בוטל/.test(it.he)) { lastKey = null; return; }
    const words = famWords(it.he);
    const type = typeOf(words);
    let key = null;
    if (type) key = "T|" + type;
    else if (SAME.test(it.he) && lastKey) key = lastKey;
    else if (words.length > 1 || (words.length === 1 && !FAM_GENERIC.has(words[0]))) key = words.join(" ") + "|" + String(it.unit || "").trim();
    if (key) {
      if (!byKey.has(key)) byKey.set(key, { words, type, members: [] });
      byKey.get(key).members.push(it);
    }
    if (!SAME.test(it.he)) lastKey = key;
  });
  const norm = (x) => String(x || "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const groups = [];
  byKey.forEach((g) => {
    if (g.members.length < 2) return;
    // The name: the words every line of the family starts with (up to five),
    // "כנ״ל" lines taking their base line's words.
    const lists = g.members.filter((m) => !SAME.test(m.he)).map((m) => famWords(m.he, 5));
    let name = lists[0] || g.words;
    lists.slice(1).forEach((l) => { let i = 0; while (i < name.length && i < l.length && name[i] === l[i]) i++; name = name.slice(0, i); });
    if (name.length < g.words.length) name = g.words;
    const he = g.type || name.join(" ");
    if (norm(he) === norm(sbName)) return;
    groups.push({ kind: "grp", code: sbCode + ".G" + String(groups.length + 1).padStart(2, "0"), he, en: he, members: g.members.map((m) => m.code) });
  });
  return groups;
}

// A quantity sum is shown for a group only when every item in it has a value
// and they all share one unit. Adding metres to units would be a number with
// no meaning.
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
// Money adds across units. It adds only the values that exist, and says how
// many of the lines had one: a missing value is not zero.
function moneySum(items, pick) {
  let total = 0, have = 0;
  items.forEach((it) => { const v = pick(it); if (v != null) { total += v; have++; } });
  return have ? { total, have, of: items.length } : null;
}

// ---------------------------------------------------------------- statuses
// SUB per BOQ code, read the way the Item Tracker reads it (30.11.26): the
// client's decision merged in from its own record, the newest approved
// revision wins, otherwise the newest revision's state. A record counts for a
// code when it was filed on that BOQ code or on the Item Tracker line.
function mergeApproval(rec, approvals) {
  const ap = rec && approvals && approvals[rec.id];
  if (!ap) return rec;
  const reviews = (rec.reviews || []).slice();
  reviews[0] = { ...(reviews[0] || {}), ...(ap.review || {}) };
  return { ...rec, reviews };
}
const signedAt = (rec) => { const rv = ((rec && rec.reviews) || [])[0] || {}; return rv.decision && rv.signedAt ? rv.signedAt : ""; };
function subHitsByCode(submittals, approvals) {
  const by = {};
  (submittals || []).forEach((x) => {
    if (!x || x.hidden) return;
    const rec = mergeApproval(x, approvals);
    const keys = [x.boqLink ? "" : x.boqCode, x.lliKey, x.boqLink === "vo" && x.voNo ? "vo:" + x.voNo : "", "sb:" + x.category + ":" + x.seq];
    keys.filter(Boolean).forEach((k, i, arr) => { if (arr.indexOf(k) !== i) return; (by[k] = by[k] || []).push(rec); });
  });
  return by;
}
function subStatusByCode(submittals, approvals) {
  const by = subHitsByCode(submittals, approvals);
  const out = {};
  Object.keys(by).forEach((code) => {
    const hits = by[code];
    const lead = hits.slice().sort((x, y) => (Number(y.rev) || 0) - (Number(x.rev) || 0))[0];
    const okd = hits.filter((x) => { const st = sbStatusOf(x); return st === "approved" || st === "approvedNoted"; })
      .sort((x, y) => String(signedAt(y)).localeCompare(String(signedAt(x))))[0] || null;
    const st = okd ? sbStatusOf(okd) : sbStatusOf(lead);
    const d = SB_DECISIONS.find((x) => x.key === st);
    const rev = " · Rev." + (Number((okd || lead).rev) || 0);
    out[code] = d ? { he: d.he + rev, en: d.en + rev, color: d.color }
      : lead.sent ? { he: L.sent[0] + rev, en: L.sent[1] + rev, color: ST.pending } : { he: L.notSent[0] + rev, en: L.notSent[1] + rev, color: ST.draft };
  });
  return out;
}
// SD per BOQ code, read the way the SD board reads it: a client approval on
// record is "approved" whatever the row says; a removed row shows nothing.
function sdStatusOf(sdRows, sdApprovals, code) {
  const v = (sdRows || {})[code];
  if (!v || v.removed) return null;
  if (sdApprovalOf(sdApprovals, code)) { const a = SD_STATUSES.find((x) => x.key === "approved"); return { he: a.he, en: a.en, color: a.color }; }
  if (!v.status) return null;
  const st = SD_STATUSES.find((x) => x.key === v.status);
  return st ? { he: st.he, en: st.en || st.he, color: st.color || ST.draft } : null;
}
const SUPPLY = { pending: ["ממתין", "Awaiting", ST.pending], partial: ["סופק חלקית", "Partly supplied", ST.info], supplied: ["סופק", "Supplied", ST.approved] };
function supplyOf(lliRows, code) {
  const v = (lliRows || {})[code];
  if (!v || !v.ordered) return null;
  const s = SUPPLY[v.status] || SUPPLY.pending;
  return { he: s[0], en: s[1], color: s[2] };
}

// ---------------------------------------------------------------- schedule
// Work days are Sunday to Thursday. Expected progress = work days passed out
// of the planned (baseline) work days, rounded to a whole percent, between 0
// and 100. No baseline dates, no percentage.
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
// The database copy, with this screen's edits laid over it: the fields that
// were touched here win, record by record (rows, orders, change orders);
// history and notes are joined by id.
function mergeDocs(base, mine, touched) {
  const out = { ...blankDoc(), ...(base || {}) };
  PARTS.forEach((part) => {
    out[part] = { ...(out[part] || {}) };
    const tp = (touched || {})[part] || {};
    Object.keys(tp).forEach((id) => {
      const rec = { ...(out[part][id] || {}) };
      Object.keys(tp[id]).forEach((f) => { rec[f] = (((mine || {})[part] || {})[id] || {})[f]; });
      out[part][id] = rec;
    });
  });
  ["history", "notes"].forEach((part) => {
    const merged = { ...(out[part] || {}) };
    Object.keys((mine || {})[part] || {}).forEach((code) => {
      const have = merged[code] || [];
      const ids = new Set(have.map((x) => x.id));
      merged[code] = have.concat((mine[part][code] || []).filter((x) => !ids.has(x.id)));
    });
    out[part] = merged;
  });
  out.v = 2;
  return out;
}

// ---------------------------------------------------------------- styles
const css = `
.ctlGauge { display: flex; flex-direction: column; align-items: center; margin: 4px auto 14px; position: relative; }
.ctlGaugeVal { margin-top: -38px; font-size: 26px; font-weight: 700; color: #354d61; line-height: 1; }
.ctlGaugeLbl { margin-top: 8px; font-size: 12px; color: #7a8590; }
.ctl{font-family:'DM Sans','Rubik',sans-serif;color:var(--ink,#333);font-size:14px;width:100%;box-sizing:border-box}
.ctl *{box-sizing:border-box}
.ctlTop{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 10px}
.ctlTabs{display:flex;gap:4px;justify-content:center;flex:1;flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;padding:4px 2px;scrollbar-width:none}
.ctlTabs::-webkit-scrollbar{display:none}
.ctlTab{border:none;background:transparent;font:inherit;font-size:13px;font-weight:500;color:var(--steel,#5b5e66);padding:6px 10px;border-radius:8px;cursor:pointer;transition:background .18s,transform .18s;display:flex;flex-direction:column;align-items:center;gap:3px;white-space:nowrap}
.ctlTab:hover{transform:scale(1.04)}
.ctlTab.on{font-weight:700}
.ctlSearch{display:flex;align-items:center;gap:6px;background:#f1f3f5;border-radius:8px;padding:0 10px;height:36px;min-width:220px}
.ctlSearch input{border:none;background:transparent;font:inherit;font-size:13.5px;outline:none;width:100%}
.ctlTools{display:flex;gap:6px;align-items:center}
.ctlBtn{border:1px solid var(--line,#dadada);background:#fff;border-radius:8px;height:36px;padding:0 12px;font:inherit;font-size:13px;font-weight:600;color:var(--ink,#333);cursor:pointer}
.ctlBtn:hover{background:var(--bina-hover,rgba(53,77,97,.12))}
.ctlSave{font-size:12.5px;color:var(--mist,#9a9da5);min-width:60px;text-align:center}
.ctlErr{color:#b94a48;text-align:center;margin:8px 0;font-weight:600}
.ctlInfo{color:#46779d;text-align:center;margin:6px 0 10px;font-size:13px}
.ctlEmpty{color:var(--mist,#9a9da5);text-align:center;margin:40px 0}
.ctlWrap{max-height:calc(100vh - 270px);overflow:auto;border:1px solid var(--line,#dadada);border-radius:12px;background:#fff}
.ctlT{width:100%;border-collapse:collapse;table-layout:fixed}
.ctlT thead th{position:sticky;z-index:2;background:var(--bina-primary,#354d61);color:#fff;font-weight:500;font-size:12px;padding:7px 4px;border:1px solid rgba(255,255,255,.14);text-align:center;line-height:1.25;letter-spacing:.1px}
.ctlT thead tr.band th{top:0;height:26px;padding:3px;font-size:12px;font-weight:600;border-color:#fff}
.ctlT thead tr.band th.blank{background:#fff}
.ctlT thead tr.cols th{top:26px}
.ctlT .fz{position:sticky;z-index:1}
.ctlT thead th.fz{z-index:4}
.ctlT td.fz.edge,.ctlT th.fz.edge{box-shadow:inset 1px 0 0 #c9ced4}
.ctlThumb{display:block;margin:auto;max-width:52px;max-height:40px;object-fit:contain;border-radius:4px}
.ctlPicBtn{position:relative;border:none;background:transparent;padding:0;cursor:zoom-in;display:block;margin:auto}
.ctlPicN{position:absolute;top:-6px;inset-inline-end:-8px;background:var(--bina-primary,#354d61);color:#fff;border-radius:999px;font-size:10.5px;font-weight:700;min-width:18px;height:18px;line-height:18px;padding:0 4px}
.ctlGal{background:#fff;border-radius:16px;max-width:min(92vw,960px);max-height:86vh;overflow:auto;padding:16px;display:flex;flex-wrap:wrap;gap:16px;justify-content:center;box-shadow:0 12px 40px rgba(0,0,0,.25)}
.ctlGal figure{margin:0;display:flex;flex-direction:column;align-items:center;gap:6px}
.ctlGal figcaption{font-size:12.5px;color:var(--steel,#5b5e66)}
.ctlGal .foot{flex-basis:100%;display:flex;justify-content:center}
.ctlBig{max-width:min(86vw,880px);max-height:62vh;object-fit:contain;border-radius:10px}
.ctlT thead.one tr.cols th{top:0}
.ctlT td{border:1px solid #ececee;padding:3px 5px;text-align:center;vertical-align:middle;font-size:13px;line-height:1.3;background:#fff}
.ctlT tr.ch td{font-weight:600}
.ctlT tr.sb td{font-weight:500}
.ctlT tr.ch td.id{background:#f2f5f7}
.ctlT tr.sb td.id{background:#f9fafb}
.ctlT tr.ch td.d,.ctlT tr.sb td.d{cursor:pointer}
.ctlT tr.vo td{background:#fffbea !important}
.ctlT tr.nt td{background:#f6f6f7;color:var(--steel,#5b5e66);font-weight:600;cursor:pointer}
.ctlT tr.spl td{background:#fafbfc;font-size:12.5px}
.ctlT tr.spl td.d{padding-inline-start:28px}
.ctlT tr.spl td .code{display:block;max-width:80px;margin:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ctlSum{margin-top:2px}.ctlSum.ok{color:#3F805D}.ctlSum.bad{color:#B94A48;font-weight:600}
.ctlT tr.cx td{background:#fbeaea !important;color:#b98a89}
.ctlT tr.cx td > *{opacity:.55}
.ctlT tr.cx td.d > *{opacity:.75}
.ctlCx{display:inline-block;background:#B94A48;color:#fff;border-radius:999px;font-size:10.5px;padding:0 7px;margin-inline-end:6px;line-height:1.6}
.ctlT tr.ing td.d{padding-inline-start:30px}
.ctlT tr.gp td{font-weight:500;background:#fcfcfd}
.ctlT tr.gp td.d{padding-inline-start:18px;cursor:pointer;color:var(--bina-primary,#354d61)}
.ctlPills{display:inline-flex;flex-direction:column;gap:3px;align-items:center}
.ctlLink{display:flex;align-items:center;gap:8px;justify-content:space-between;padding:4px 0;border-bottom:1px solid #eee}
.ctlLink>span:first-child{flex:1;text-align:start}
.ctlT tr.star td{background:#fffaf0}
.ctlT .ctlStar svg{color:#C68D35;fill:#C68D35}
.ctlT tr.ntl td{background:#fbfbfb;color:#6b6e75;font-size:12.5px}
.ctlT tr.ntl .ctlDesc{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;text-align:start}
.ctlT tr.voHead td{background:#fdf5d3 !important;font-weight:600}
.ctlT tr.ord td.id{background:#fbfbfb}
.ctlT .num{font-family:'DM Sans',sans-serif;font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate}
.ctlT .code{font-family:'DM Sans',sans-serif;font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate;white-space:nowrap;font-size:12.5px}
.ctlT .sm{font-size:11px;color:#8a8d94;font-weight:400}
.ctlLock{display:inline-flex;align-items:center;gap:4px;color:#6b6e75}
.ctlLock svg{opacity:.55}
.ctlIn{width:100%;border:none;background:#f6f7f8;border-radius:6px;font:inherit;font-size:12.5px;font-weight:400;padding:4px 6px;text-align:center;transition:background .18s}
.ctlIn:hover{background:#eef1f3}
.ctlIn.ltr{direction:ltr}
.ctlIn.inh{color:#9a9da5;font-style:italic}
.ctlIn:focus{outline:2px solid var(--bina-accent,#9ebdc5);background:#fff}
select.ctlIn{appearance:auto;padding:3px 2px;font-weight:500}
.ctlPill{display:inline-block;max-width:100%;overflow:hidden;text-overflow:ellipsis;vertical-align:middle;border-radius:999px;padding:1px 8px;font-size:11px;font-weight:500;color:#fff;white-space:nowrap;line-height:1.6}
.ctlDash{color:#b4b6bd}
.ctlGap.pos{color:#3f805d;font-weight:700}.ctlGap.neg{color:#b94a48;font-weight:700}.ctlGap.zero{color:#919191;font-weight:700}
.ctlIco{border:none;background:transparent;cursor:pointer;color:var(--steel,#5b5e66);padding:2px;display:inline-flex;align-items:center;gap:2px;font:inherit;font-size:11.5px;transition:transform .18s}
.ctlIco:hover{color:var(--bina-primary,#354d61);transform:scale(1.04)}
.ctlRo{display:inline-block;padding:2px 4px;color:#5b5e66}
.ctlVoNo{border:0;background:none;padding:0;cursor:pointer;color:var(--bina-primary,#354d61);text-decoration:underline dotted;text-underline-offset:3px;font:inherit}
.ctlCmd{display:inline-flex;gap:2px}
.ciSheet{background:#eef1f3;border-radius:14px;width:min(900px,96vw);max-height:94vh;display:flex;flex-direction:column;box-shadow:0 12px 40px rgba(0,0,0,.2)}
.ciPage{background:#fff;margin:16px 16px 0;border:1.2px solid #354d61;border-radius:12px;padding:18px 20px;overflow-y:auto;font-size:13px;color:#2c3a46}
.ciHdr{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:center;border-bottom:2px solid #354d61;padding-bottom:10px;margin-bottom:6px}
.ciNo{justify-self:end;border:1.2px solid #354d61;border-radius:8px;padding:6px 18px;text-align:center;line-height:1.35}
.ciNo b{display:block;font-size:11.5px;color:#354d61}.ciNo span{display:block;font-size:16px;font-weight:700}.ciNo small{display:block;font-size:11px;color:#8a93a1}
.ciTtl{text-align:center;font-size:22px;font-weight:700;color:#354d61}.ciTtl small{display:block;font-size:12px;font-weight:400;color:#6b7280}
.ciLogo{justify-self:start;max-height:54px;max-width:180px}
.ciBar{background:#354d61;color:#fff;text-align:center;font-weight:600;font-size:12.5px;padding:5px;margin-top:12px}
.ciInfo,.ciPrice{width:100%;border-collapse:collapse}.ciInfo th,.ciInfo td,.ciPrice th,.ciPrice td{border:1px solid #d5dbe2;padding:5px 7px;vertical-align:middle}
.ciInfo th{background:#e8ecef;width:16%;text-align:right;font-weight:600}.ciInfo td{text-align:center}
.ciPrice th{background:#e8ecef;font-weight:600;font-size:12px}.ciPrice td{text-align:center}.ciPrice th.x,.ciPrice td.x{width:28px;border:0;background:#fff}
.ciIn{width:100%;border:0;background:#f1f3f5;border-radius:6px;padding:6px 8px;font:inherit;color:#2c3a46;box-sizing:border-box}
.ciIn.c{text-align:center}.ciIn:disabled{background:transparent;color:#2c3a46}
.ciUp b{display:block;font-weight:600}.ciBase{display:flex;align-items:center;gap:4px;margin-top:3px;font-size:10.5px;color:#8a93a1}.ciBase .ciIn{padding:3px 5px;font-size:11.5px;width:70px}
.ciBase label{display:inline-flex;align-items:center;gap:2px;white-space:nowrap}
.ciSum{font-weight:600}.ciTot td{background:#eef1f3;font-weight:700;text-align:right}.ciTot td[dir=ltr]{text-align:center}
.ciNotes{border:1px solid #d5dbe2;border-top:0;padding:8px 10px;display:grid;gap:6px}
.ciNote{display:grid;grid-template-columns:22px 1fr 26px;align-items:center;gap:6px}.ciNote.doc{grid-template-columns:1fr 40% 26px}
.ciAdd{justify-self:center;display:inline-flex;align-items:center;gap:4px;border:1px solid #dadada;background:#fff;border-radius:8px;padding:4px 14px;font:inherit;font-size:12px;cursor:pointer;margin:6px auto 0}
.ciPrice + .ciAdd{display:flex}
.ciHint{font-size:11px;color:#8a93a1;text-align:center;margin:6px 0 0}
.ciBy{text-align:center;color:#6b7280;font-size:12px;margin-top:12px}
.ciFoot{display:flex;justify-content:center;gap:8px;padding:12px 16px 14px;flex-wrap:wrap}
.ciDel{color:#b94a48}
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
.ctlDesc{border:none;background:transparent;font:inherit;color:inherit;cursor:pointer;padding:0;width:100%;text-align:center;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.35}
.ctlDesc:hover{color:var(--bina-primary,#354d61);text-decoration:underline dotted}
.ctlFull{white-space:pre-wrap;line-height:1.6;font-size:14.5px;background:#f6f7f8;border-radius:8px;padding:10px 12px;margin:0 0 10px}
.ctlFullLbl{font-size:12px;color:var(--mist,#9a9da5);margin:8px 0 4px;font-weight:600}
.ctlPrimary{background:var(--bina-primary,#354d61);color:#fff;border-color:var(--bina-primary,#354d61)}
.ctlPrimary:hover{background:#2d4253}
`;

// ---------------------------------------------------------------- columns
// The identity columns (commands, item no., description) are in every tab.
// Each other column belongs to a group, which draws the coloured band above
// it in the colour of the tab it comes from.
// D-020 5: five identity columns, frozen in every view: commands, item no.,
// type mark, short description, image. Type mark and image come from the
// Item Tracker line of the same BOQ code (one record, no copy).
const ID_COLS = ["cmd", "code", "mark", "desc", "img"];
const GROUPS = {
  general: { tab: "general", cols: ["supplier"] },
  qty: { tab: "qty", cols: ["unit", "qtyBoq", "planQty", "qtyPmo", "qtyGap"] },
  appr: { tab: "appr", cols: ["sub", "sd"] },
  orders: { tab: "orders", cols: ["oNo", "oDate", "oDelivery", "oSupplier", "oQty", "supply"] },
  changes: { tab: "changes", cols: ["vNo", "vReq", "vSub", "vReqAmt", "vApprAmt", "vStatus", "vApprDate"] },
  budget: { tab: "budget", cols: ["price", "boqTotal", "plannedCost", "actualCost", "budgetGap"] },
  plan: { tab: "sched", cols: ["planStart", "planEnd"] },
  upd: { tab: "sched", cols: ["updStart", "updEnd"] },
  act: { tab: "sched", cols: ["actStart", "actEnd"] },
  prog: { tab: "sched", cols: ["expected", "progress", "gap"] },
  handover: { tab: "handover", cols: HO_FIELDS },
};
// Her rule (21.12.2026): the tab icons are filters and more than one can be on.
// "All" (nothing picked) shows every tab's columns, in the order of the icons;
// picking icons shows only those tabs, still in the order of the icons.
const TAB_GROUPS = {
  general: ["general"], qty: ["qty"], appr: ["appr"], orders: ["orders"], changes: ["changes"],
  budget: ["budget"], sched: ["plan", "upd", "act", "prog"], handover: ["handover"],
};
const FILTER_KEYS = Object.keys(TAB_GROUPS);
function layoutFor(shown) {
  const groups = [];
  FILTER_KEYS.forEach((k) => { if (shown.includes(k)) TAB_GROUPS[k].forEach((g) => groups.push([g, GROUPS[g].cols])); });
  const cols = ID_COLS.slice();
  const bands = [{ g: null, span: ID_COLS.length }];
  groups.forEach(([g, list]) => { list.forEach((c) => cols.push(c)); bands.push({ g, span: list.length }); });
  cols.push("notes");
  bands.push({ g: null, span: 1 });
  const groupOf = {};
  groups.forEach(([g, list]) => list.forEach((c) => { groupOf[c] = g; }));
  return { cols, bands, groupOf };
}
const WIDTH = {
  cmd: 40, code: 92, mark: 84, desc: null, img: 64, unit: 56, supplier: 140, qtyBoq: 88, planQty: 92, qtyPmo: 92, qtyGap: 80,
  sub: 150, sd: 130, supply: 108, oNo: 104, oDate: 126, oDelivery: 126, oSupplier: 126, oQty: 90,
  vNo: 90, vReq: 126, vSub: 126, vReqAmt: 104, vApprAmt: 104, vStatus: 130, vApprDate: 126,
  price: 96, boqTotal: 110, plannedCost: 110, actualCost: 110, budgetGap: 110,
  planStart: 122, planEnd: 122, updStart: 122, updEnd: 122, actStart: 122, actEnd: 122, expected: 72, progress: 80, gap: 64,
  hoOm: 130, hoAsMade: 130, hoWarranty: 130, hoContractor: 130, hoDesigners: 130, notes: 70,
};
// An opaque light shade of a colour (for sticky headers that must hide rows).
const soft = (hex, a) => { const n = parseInt(hex.slice(1), 16); const m = (v) => Math.round(255 - (255 - v) * a); return `rgb(${m((n >> 16) & 255)},${m((n >> 8) & 255)},${m(n & 255)})`; };
const tint = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

export function ControlTable({ projectId, projectName, currentEmail, isRTL = true, boqData, lliRows, trackerPics, sdRows, sdApprovals, submittals, submittalApprovals, projectMarkup, printLogo, printShell, onCreateSubmittal }) {
  const he = isRTL !== false;
  const t = (k) => tr(L[k], he);
  const [doc, setDoc] = useState(null);
  const [loadedFor, setLoadedFor] = useState(null);
  const [err, setErr] = useState("");
  const [saveState, setSaveState] = useState("");
  const [picked, setPicked] = useState([]);   // [] = All
  const shown = picked.length ? picked : FILTER_KEYS;
  const has = (k) => shown.includes(k);
  // Rows that belong to one tab (orders under a line, change orders under a
  // chapter) show only when that tab is picked, never in "All" (her rule 21.12.2026).
  const picks = (k) => picked.includes(k);
  const pickTab = (k) => setPicked((p) => (k === "all" ? [] : p.includes(k) ? p.filter((x) => x !== k) : FILTER_KEYS.filter((x) => x === k || p.includes(x))));
  const [q, setQ] = useState("");
  const [open, setOpen] = useState({});            // chapter / sub code -> open; unset = default (chapters open to sub-chapter level, sub-chapters closed)
  const [noteFor, setNoteFor] = useState(null);     // code
  const [histFor, setHistFor] = useState(null);     // history key
  const [imgFor, setImgFor] = useState(null);       // picture shown large
  // Frozen identity columns: their offsets come from the widths the table
  // actually gave them (the description column is flexible).
  const headRef = useRef(null);
  const [fz, setFz] = useState({});
  useLayoutEffect(() => {
    const measure = () => {
      const row = headRef.current;
      if (!row) return;
      const next = {};
      let off = 0;
      Array.from(row.children).some((th, i) => {
        if (i >= ID_COLS.length) return true;
        next[ID_COLS[i]] = off; off += th.offsetWidth; return false;
      });
      setFz((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  });
  const [noteText, setNoteText] = useState("");
  const [descFor, setDescFor] = useState(null);
  const [starFor, setStarFor] = useState(null);     // submittal behind a star row     // BOQ item shown in full
  const docRef = useRef(null); docRef.current = doc;
  const touchedRef = useRef({});
  const dirtyRef = useRef(false);
  const runRef = useRef(0);
  const timerRef = useRef(null);

  const tree = useMemo(() => buildTree(boqData), [boqData]);
  const subMap = useMemo(() => subStatusByCode(submittals, submittalApprovals), [submittals, submittalApprovals]);
  const subHits = useMemo(() => subHitsByCode(submittals, submittalApprovals), [submittals, submittalApprovals]);
  const hasPrice = useMemo(() => tree.some((ch) => ch.subs.some((sb) => sb.items.some((it) => it.price != null))), [tree]);

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let off = false;
    setDoc(null); setLoadedFor(null); setErr(""); dirtyRef.current = false; touchedRef.current = {};
    (async () => {
      const { data: row, error } = await supabase.from("app_state").select("value").eq("key", KEY(projectId)).maybeSingle();
      if (off) return;
      if (error) { console.warn("[control] load failed", error); setErr(t("loadFail") + (error.message || "")); return; }
      const d = { ...blankDoc(), ...((row && row.value) || {}) };
      PARTS.concat(["history", "notes"]).forEach((p) => { d[p] = d[p] || {}; });
      console.info("[control] loaded", projectId, Object.keys(d.rows).length, Object.keys(d.orders).length, Object.keys(d.vos).length);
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
      PARTS.forEach((p) => {
        const was = touched[p] || {};
        const now = touchedRef.current[p] = touchedRef.current[p] || {};
        Object.keys(was).forEach((id) => { now[id] = { ...was[id], ...(now[id] || {}) }; });
      });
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

  // One field of one record. Every change leaves a line in the history.
  const histKey = (part, id) => (part === "rows" ? id : part === "orders" ? "order:" + id : part === "splits" ? "split:" + id : "vo:" + id);
  const setRec = (part, id, f, raw, base) => {
    const value = raw === "" || raw === undefined ? null : raw;
    setDoc((cur) => {
      if (!cur) return cur;
      const next = { ...cur, [part]: { ...cur[part] }, history: { ...cur.history } };
      const isNew = !!base && !next[part][id];
      const rec = { ...(base || {}), ...(next[part][id] || {}) };
      const from = isNew ? undefined : rec[f] == null ? null : rec[f];
      if (from === value) return cur;
      rec[f] = value;
      next[part][id] = rec;
      const hk = histKey(part, id);
      if (!isNew || value != null) next.history[hk] = (next.history[hk] || []).concat([{ id: uid(), f, from: from === undefined ? null : from, to: value, at: new Date().toISOString(), by: currentEmail || "" }]);
      const tp = touchedRef.current[part] = touchedRef.current[part] || {};
      tp[id] = { ...(tp[id] || {}), [f]: true, ...(base ? Object.fromEntries(Object.keys(base).map((k) => [k, true])) : {}) };
      dirtyRef.current = true;
      docRef.current = next;
      return next;
    });
    schedule();
  };
  const setField = (code, f, raw) => setRec("rows", code, f, raw);
  const addOrder = (code) => { const id = uid(); setRec("orders", id, "no", "", { id, code, no: null }); setRec("orders", id, "date", today()); };
  // Her rule (21.12.2026): a change order is numbered by its chapter and a
  // running number of three digits, VO-08.001, VO-08.002 ... per chapter. Set
  // once when the row is opened and never reused, removed rows included.
  const voSeq = (v) => { const m = /\.(\d+)$/.exec(String(v.no || "")); return v.seq || (m ? +m[1] : 0); };
  // 22.12.26 — her final format: VO-99.<chapter>.<3 digits>. Older rows
  // keep the number they were given (VO-08.001) and show as VO-99.08.001.
  const nextVoNo = (ch) => {
    const seq = 1 + Object.values(doc.vos || {}).filter((v) => v.ch === ch).reduce((m, v) => Math.max(m, voSeq(v)), 0);
    return { seq, no: "VO-99." + ch + "." + String(seq).padStart(3, "0") };
  };
  // 22.12.26 — "+" opens the change-instruction form; its values enter the
  // table on the first save and are locked once the form is approved.
  const [ciFor, setCiFor] = useState(null);
  const saveCi = (form, total) => {
    let id = ciFor.id;
    if (!id) {
      id = uid();
      const { seq, no } = nextVoNo(ciFor.ch);
      setRec("vos", id, "no", no, { id, ch: ciFor.ch, no: null, seq });
      setRec("vos", id, "status", "submitted");
      setCiFor({ ...ciFor, id });
    }
    setRec("vos", id, "form", form);
    setRec("vos", id, "desc", String(form.subject || "").trim());
    setRec("vos", id, "subDate", form.date || null);
    setRec("vos", id, "reqAmt", total);
  };
  const approveCi = (on) => {
    const v = (doc.vos || {})[ciFor.id];
    if (!v || !v.form) return;
    setRec("vos", v.id, "form", on
      ? { ...v.form, approved: true, approvedAt: new Date().toISOString(), approvedBy: currentEmail || "" }
      : { ...v.form, approved: false, approvedAt: null, approvedBy: null });
  };
  const addVo = (ch) => setCiFor({ id: null, ch });
  const removeRec = (part, id) => { if (typeof window !== "undefined" && !window.confirm(t("removeAsk"))) return; setRec(part, id, "removed", true); };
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
      return { ...sb, items, notes: ql ? (sb.notes || []).filter(hit) : sb.notes };
    }).filter((sb) => !ql || sb.items.length || hit(sb) || hit(ch));
    return { ...ch, subs };
  }).filter((ch) => !ql || ch.subs.length || hit(ch)), [tree, ql]);

  if (err && !doc) return html`<div className="ctl" dir=${he ? "rtl" : "ltr"}><style>${css}</style><p className="ctlErr">${err}</p></div>`;
  if (!doc) return html`<div className="ctl" dir=${he ? "rtl" : "ltr"}><style>${css}</style><p className="ctlEmpty">${t("loading")}</p></div>`;

  const { cols, bands, groupOf } = layoutFor(shown);
  const rowOf = (code) => (doc.rows || {})[code] || {};
  const ordersOf = (code) => Object.values(doc.orders || {}).filter((o) => o.code === code && !o.removed).sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) || String(a.id).localeCompare(String(b.id)));
  // Her rule (21.12.2026): a submittal filed under a chapter with no line
  // number (or under a change order that has no number yet) sits at the end
  // of the chapter, marked with a star; the star opens the note written on it.
  const linkedAll = {};
  Object.values(doc.rows || {}).forEach((r) => String((r && r.sbLinks) || "").split(",").forEach((k) => { if (k.trim()) linkedAll[k.trim()] = true; }));
  const starsOf = (ch) => {
    const by = {};
    (submittals || []).forEach((x) => {
      if (!x || x.hidden || x.boqChapter !== ch) return;
      if (!(x.boqLink === "free" || (x.boqLink === "vo" && !x.voNo))) return;
      const k = x.category + ":" + x.seq;
      if (linkedAll[k]) return;   // linked to a line in this table: shown there
      if (!by[k] || (Number(x.rev) || 0) > (Number(by[k].rev) || 0)) by[k] = x;
    });
    return Object.values(by).sort((a, b) => String(a.category).localeCompare(String(b.category)) || (Number(a.seq) || 0) - (Number(b.seq) || 0));
  };
  // Her rule (21.12.2026): several submittals or SD can be linked to one BOQ
  // line (several colours of the same quantity). The links are the control
  // table's own (rows[code].sbLinks / sdLinks, comma separated), so the
  // submittal and SD records are never rewritten.
  const latestSubs = () => {
    const by = {};
    (submittals || []).forEach((x) => {
      if (!x || x.hidden) return;
      const k = x.category + ":" + x.seq;
      if (!by[k] || (Number(x.rev) || 0) > (Number(by[k].rev) || 0)) by[k] = x;
    });
    return by;
  };
  const listOf = (v) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean);
  const ownSubs = (code) => { const by = latestSubs(); return Object.keys(by).filter((k) => !by[k].boqLink && by[k].boqCode === code); };
  const subKeysOf = (code) => { const own = ownSubs(code); return own.concat(listOf(rowOf(code).sbLinks).filter((k) => own.indexOf(k) < 0)); };
  const sdKeysOf = (code) => { const own = (sdRows || {})[code] && !(sdRows || {})[code].removed ? [code] : []; return own.concat(listOf(rowOf(code).sdLinks).filter((k) => k !== code)); };
  // Her rule (21.12.2026): a line with several submittals (several types or
  // colours of the same quantity) opens like a tree, one row per submittal,
  // each with its own quantity; the line shows their sum against its BOQ qty.
  const splitKeys = (code) => subKeysOf(code);
  const splitId = (code, k) => code + "|" + k;
  const pills = (list) => {
    const ps = list.filter(Boolean);
    if (!ps.length) return dash;
    if (ps.length === 1) return pill(ps[0]);
    return html`<span className="ctlPills">${ps.slice(0, 2).map((p) => pill(p))}${ps.length > 2 ? html`<span className="num sm">+${ps.length - 2}</span>` : null}</span>`;
  };
  const subLabel = (x) => (x ? (x.typeId || x.itemDescription || "Submittal") + (x.seq != null ? " · #" + x.seq : "") + " · Rev." + (Number(x.rev) || 0) : "");
  const sdLabel = (k) => { const v = (sdRows || {})[k] || {}; return k + (v.desc ? " · " + v.desc : v.dwgNo ? " · " + v.dwgNo : ""); };
  const vosOf = (ch) => Object.values(doc.vos || {}).filter((v) => v.ch === ch && !v.removed).sort((a, b) => voSeq(a) - voSeq(b) || String(a.reqDate || a.id).localeCompare(String(b.reqDate || b.id)));
  const name = (n) => (he ? n.he || n.en : n.en || n.he);
  const dash = html`<span className="ctlDash">—</span>`;
  const pill = (s) => (s ? html`<span className="ctlPill" style=${{ background: s.color }}>${he ? s.he : s.en}</span>` : dash);
  const gapCell = (g, fmt) => (g == null ? dash : html`<span className=${"num ctlGap " + (g === 0 ? "zero" : g > 0 ? "pos" : "neg")}>${g > 0 ? "+" : ""}${fmt(g)}</span>`);
  const locked = (v, fmt) => (v == null ? dash : html`<span className="ctlLock" title=${t("locked")}><${Lock} size=${12} /><span className="num">${fmt(v)}</span></span>`);

  // Inputs for any record: rows (by code), orders and change orders (by id).
  const valOf = (part, id, f) => (part === "rows" ? rowOf(id)[f] : ((doc[part] || {})[id] || {})[f]);
  const numIn = (part, id, f, opts = {}) => html`<input className="ctlIn ltr" inputMode="decimal" value=${valOf(part, id, f) ?? ""}
      onChange=${(e) => {
        let v = e.target.value.replace(/[^\d.\-]/g, "");
        if (opts.pct && v !== "") { const n = Math.max(0, Math.min(100, Math.round(Number(v)))); v = isFinite(n) ? n : ""; }
        setRec(part, id, f, v === "" ? "" : opts.pct ? v : v);
      }} />`;
  const dateIn = (part, id, f) => html`<input className="ctlIn ltr" type="date" value=${valOf(part, id, f) || ""} onChange=${(e) => setRec(part, id, f, e.target.value)} />`;
  const textIn = (part, id, f) => html`<input className="ctlIn" value=${valOf(part, id, f) || ""} onChange=${(e) => setRec(part, id, f, e.target.value)} />`;
  const selectIn = (part, id, f, options) => {
    const v = valOf(part, id, f) || "";
    const st = options.find((o) => o.key === v);
    return html`<select className="ctlIn" value=${v} style=${st ? { color: st.color } : undefined} onChange=${(e) => setRec(part, id, f, e.target.value)}>
      <option value="">—</option>
      ${options.map((o) => html`<option key=${o.key} value=${o.key}>${he ? o.he : o.en}</option>`)}
    </select>`;
  };
  const noteBtns = (code, hk) => {
    const n = ((doc.notes || {})[code] || []).length;
    const h = ((doc.history || {})[hk || code] || []).length;
    return html`<span>
      ${code ? html`<button type="button" className="ctlIco" title=${t("notes")} onClick=${() => { setNoteFor(code); setNoteText(""); }}><${MessageSquarePlus} size=${16} strokeWidth=${1.75} />${n ? html`<span className="num">${n}</span>` : null}</button>` : null}
      ${h ? html`<button type="button" className="ctlIco" title=${t("hist")} onClick=${() => setHistFor(hk || code)}><${History} size=${16} strokeWidth=${1.75} /></button>` : null}
    </span>`;
  };

  // Supplier: an item without its own supplier inherits the nearest group's.
  const supplierOf = (code, parents) => {
    const own = rowOf(code).supplier;
    if (own) return { v: own, inh: false };
    for (const p of parents) { const s = rowOf(p).supplier; if (s) return { v: s, inh: true }; }
    return { v: "", inh: false };
  };
  const supplierIn = (code, parents) => {
    const s = supplierOf(code, parents);
    return html`<input className=${"ctlIn" + (s.inh ? " inh" : "")} title=${s.inh ? t("inherited") : undefined} value=${s.inh ? "" : s.v} placeholder=${s.inh ? s.v : ""}
      onChange=${(e) => setField(code, "supplier", e.target.value)} />`;
  };

  const schedCells = (code) => {
    const r = rowOf(code);
    const exp = expectedPct(r);
    const act = r.progress == null || r.progress === "" ? null : Number(r.progress);
    return {
      planStart: dateIn("rows", code, "planStart"), planEnd: dateIn("rows", code, "planEnd"),
      updStart: dateIn("rows", code, "updStart"), updEnd: dateIn("rows", code, "updEnd"),
      actStart: dateIn("rows", code, "actStart"), actEnd: dateIn("rows", code, "actEnd"),
      progress: numIn("rows", code, "progress", { pct: true }),
      expected: exp == null ? dash : html`<span className="num">${exp}%</span>`,
      gap: gapCell(exp == null || act == null ? null : act - exp, (g) => g),
    };
  };
  const costCells = (code, boqTotal) => {
    const r = rowOf(code);
    const p = num(r.plannedCost), a = num(r.actualCost);
    return {
      plannedCost: numIn("rows", code, "plannedCost"), actualCost: numIn("rows", code, "actualCost"),
      budgetGap: gapCell(p == null || a == null ? null : p - a, fmtMoney),
      boqTotal,
    };
  };
  const partialNote = (s) => (s && s.have < s.of ? html`<div className="sm">${t("partial")} ${s.have}/${s.of}</div>` : null);

  // The short description (D-020 5): what she typed here, else the wording she
  // gave the item in the Item Tracker, else the first clause of the BOQ text.
  // A click opens the line in full, exactly as the BOQ has it.
  const shortOf = (it) => {
    const own = String(rowOf(it.code).short || "").trim();
    if (own) return { text: own, src: "own" };
    const lli = String(((lliRows || {})[it.code] || {}).desc || "").trim();
    if (lli) return { text: lli.split("\n")[0], src: "lli" };
    // Like a BiNA group name: the first clause, up to 80 characters.
    const full = name(it);
    const first = full.split(/[,،;]/)[0].trim();
    return { text: first.length <= 80 ? first : first.slice(0, 79) + "…", src: "boq", cut: first !== full.trim() };
  };
  const shortDesc = (it) => html`<button type="button" className="ctlDesc" dir="auto" title=${t("fullDesc")} onClick=${() => setDescFor(it)}>${shortOf(it).text}${shortOf(it).cut ? " …" : ""}</button>`;
  const lliOf = (code) => (lliRows || {})[code] || {};
  const markOf = (code) => { const m = String(lliOf(code).typeMark || "").trim(); return m ? html`<span className="code">${m}</span>` : ""; };
  // The pictures tied to the BOQ line.
  const picsOf = (code) => {
    const out = [];
    const add = (src, cap) => { if (src && !out.some((p) => p.src === src)) out.push({ src, cap }); };
    // 23.12.2026 — her rule: the Item Tracker's picture is the right one. It
    // comes from the line's own row, from the rows added by hand that answer
    // the line, or from the product the line is part of (trackerPics).
    const own = he ? "מעקב פריטים" : "Item Tracker";
    ((trackerPics || {})[code] || []).forEach((p) => add(p.src, own + (p.cap ? " · " + p.cap : "")));
    const linked = listOf(rowOf(code).sbLinks).flatMap((k) => subHits["sb:" + k] || []);
    const hits = (subHits[code] || []).concat(linked);
    hits.forEach((x) => { if (x.lliKey) add(lliOf(x.lliKey).image, own); });
    // A submittal's own picture only where the tracker has none.
    if (!out.length) hits.slice().sort((x, y) => (Number(y.rev) || 0) - (Number(x.rev) || 0))
      .forEach((x) => add(x.image && x.image.thumb, "Submittal Rev." + (Number(x.rev) || 0)));
    return out;
  };
  const imgOf = (code) => {
    const pics = picsOf(code);
    if (!pics.length) return "";
    return html`<button type="button" className="ctlPicBtn" onClick=${() => setImgFor(pics)}><img className="ctlThumb" src=${pics[0].src} alt="" />${pics.length > 1 ? html`<span className="ctlPicN">${pics.length}</span>` : null}</button>`;
  };
  const itemCells = (it, parents) => {
    const r = rowOf(it.code);
    const pmo = num(r.pmoQty);
    const orders = ordersOf(it.code);
    const total = it.price != null && it.qty != null ? it.price * it.qty : null;
    return {
      code: html`<span className="code">${it.code}</span>`,
      mark: splitKeys(it.code).length > 1 ? html`<span className="sm">${splitKeys(it.code).length} ${t("marks")}</span>` : markOf(it.code),
      desc: r.cancelled ? html`<span><span className="ctlCx">${t("cancelled")}</span>${shortDesc(it)}</span>` : shortDesc(it),
      img: imgOf(it.code),
      unit: it.unit || "",
      supplier: supplierIn(it.code, parents),
      qtyBoq: (() => {
        const ks = splitKeys(it.code);
        if (ks.length < 2) return locked(it.qty, fmtNum);
        const sum = ks.reduce((m, k) => { const v = num(((doc.splits || {})[splitId(it.code, k)] || {}).qty); return v == null ? m : (m || 0) + v; }, null);
        const ok = sum != null && it.qty != null && Math.abs(sum - it.qty) < 1e-9;
        return html`<span>${locked(it.qty, fmtNum)}<div className="sm num ctlSum" style=${{ color: sum == null ? "#9a9da5" : ok ? "#3F805D" : "#B94A48", fontWeight: ok || sum == null ? 400 : 600 }} title=${t("splitSum")}>Σ ${sum == null ? "—" : fmtNum(sum)}</div></span>`;
      })(),
      planQty: numIn("rows", it.code, "planQty"),
      qtyPmo: numIn("rows", it.code, "pmoQty"),
      qtyGap: gapCell(pmo == null || it.qty == null ? null : pmo - it.qty, fmtNum),
      sub: (() => { const ks = subKeysOf(it.code); return ks.length ? pills(ks.map((k) => subMap["sb:" + k])) : pill(subMap[it.code]); })(),
      sd: pills(sdKeysOf(it.code).map((k) => sdStatusOf(sdRows, sdApprovals, k))),
      supply: pill(supplyOf(lliRows, it.code)),
      oNo: orders.length ? html`<span className="num">${orders.length === 1 ? orders[0].no || "1" : orders.length + " " + (he ? "הזמנות" : "orders")}</span>` : dash,
      oQty: (() => { const s = moneySum(orders, (o) => num(o.qty)); return s ? html`<span className="num">${fmtNum(s.total)}</span>` : dash; })(),
      price: locked(it.price, fmtMoney),
      ...costCells(it.code, total == null ? dash : html`<span className="num">${fmtMoney(total)}</span>`),
      ...schedCells(it.code),
      notes: noteBtns(it.code),
    };
  };
  const groupCells = (g, items, parents) => {
    const sumBoq = groupSum(items, (it) => it.qty);
    const sumPmo = groupSum(items, (it) => num(rowOf(it.code).pmoQty));
    const sumPlan = groupSum(items, (it) => num(rowOf(it.code).planQty));
    const tot = moneySum(items, (it) => (it.price != null && it.qty != null ? it.price * it.qty : null));
    const chev = isOpen(g.code) ? ChevronDown : (he ? ChevronLeft : ChevronRight);
    const cells = {
      cmd: html`<button type="button" className="ctlIco" onClick=${() => toggle(g.code)}><${chev} size=${16} /></button>`,
      code: html`<span className="code">${g.code}</span>`,
      desc: html`<span dir="auto">${name(g)}</span>`,
      unit: sumBoq ? sumBoq.unit : "",
      supplier: supplierIn(g.code, parents),
      qtyBoq: sumBoq ? html`<span className="num">${fmtNum(sumBoq.total)}</span>` : "",
      planQty: sumPlan ? html`<span className="num">${fmtNum(sumPlan.total)}</span>` : "",
      qtyPmo: sumPmo ? html`<span className="num">${fmtNum(sumPmo.total)}</span>` : "",
      qtyGap: sumBoq && sumPmo ? gapCell(sumPmo.total - sumBoq.total, fmtNum) : "",
      ...costCells(g.code, tot ? html`<span><span className="num">${fmtMoney(tot.total)}</span>${partialNote(tot)}</span>` : ""),
      ...schedCells(g.code),
      notes: noteBtns(g.code),
    };
    HO_FIELDS.forEach((f) => { cells[f] = selectIn("rows", g.code, f, HO_STATUS); });
    return cells;
  };
  const orderCells = (o, it) => ({
    cmd: html`<button type="button" className="ctlIco" title=${t("remove")} onClick=${() => removeRec("orders", o.id)}><${Trash2} size=${14} /></button>`,
    code: html`<span className="sm">${t("orderOf")}</span>`,
    desc: html`<span className="sm">${name(it)}</span>`,
    oNo: textIn("orders", o.id, "no"),
    oDate: dateIn("orders", o.id, "date"),
    // The delivery date of the order is the original one: once written it is
    // kept, and a new date goes in the supplier's update column.
    oDelivery: o.delivery ? html`<span className="ctlLock" title=${t("lockedDelivery")}><${Lock} size=${12} /><span className="num">${fmtDate(o.delivery)}</span></span>` : dateIn("orders", o.id, "delivery"),
    oSupplier: dateIn("orders", o.id, "supplierDate"),
    oQty: numIn("orders", o.id, "qty"),
    notes: noteBtns(null, "order:" + o.id),
  });
  const voCells = (v) => {
    const lk = !!(v.form && v.form.approved);
    const ro = (val) => (val == null || val === "" ? dash : html`<span className="ctlRo">${val}</span>`);
    return {
    cmd: html`<span className="ctlCmd"><button type="button" className="ctlIco" title="טופס הוראת השינוי" onClick=${() => setCiFor({ id: v.id, ch: v.ch })}><${FilePen} size=${14} /></button><button type="button" className="ctlIco" title=${t("remove")} onClick=${() => removeRec("vos", v.id)}><${Trash2} size=${14} /></button></span>`,
    code: html`<span className="code">VO</span>${lk ? html` <${Lock} size=${11} />` : null}`,
    desc: lk ? ro(v.desc) : textIn("vos", v.id, "desc"),
    vNo: v.no ? html`<button type="button" className="ctlVoNo code" title="טופס הוראת השינוי" onClick=${() => setCiFor({ id: v.id, ch: v.ch })}>${voLabel(v.no)}</button>` : dash,
    sub: v.no ? pill(subMap["vo:" + v.no]) : dash,
    vReq: dateIn("vos", v.id, "reqDate"), vSub: lk ? ro(v.subDate) : dateIn("vos", v.id, "subDate"),
    vReqAmt: lk ? ro(fmtNum(v.reqAmt)) : numIn("vos", v.id, "reqAmt"), vApprAmt: numIn("vos", v.id, "apprAmt"),
    vStatus: selectIn("vos", v.id, "status", VO_STATUS), vApprDate: dateIn("vos", v.id, "apprDate"),
    notes: noteBtns(null, "vo:" + v.id),
    };
  };

  const fzCls = (c) => (c in fz ? "fz" + (c === "img" ? " edge" : "") : "");
  const fzStyle = (c) => (c in fz ? { [he ? "right" : "left"]: fz[c] } : {});
  const tabColor = (c) => { const g = groupOf[c]; return g ? TAB[GROUPS[g].tab].color : null; };
  const tr_ = (key, cls, cells, onHead) => html`<tr key=${key} className=${cls}>
    ${cols.map((c) => {
      const col = tabColor(c);
      const isId = !col && c !== "notes";
      const st = col && cls !== "vo" && cls !== "voHead" && cls.indexOf("cx") < 0 ? { background: tint(col, cls === "ch" ? 0.07 : cls === "sb" ? 0.045 : 0.022) } : {};
      return html`<td key=${c} className=${(c === "desc" ? "d " : "") + (isId ? "id " : "") + fzCls(c)}
        style=${{ ...st, ...fzStyle(c) }}
        onClick=${c === "desc" && onHead ? onHead : undefined}>${cells[c] ?? ""}</td>`;
    })}
  </tr>`;
  const toggle = (code) => setOpen((s) => ({ ...s, [code]: !isOpen(code) }));
  const allCodes = (v) => { const o = {}; tree.forEach((ch) => { o[ch.code] = v; ch.subs.forEach((sb) => { o[sb.code] = v; (sb.groups || []).forEach((g) => { o[g.code] = v; }); }); }); return o; };
  // Her rule (21.12.2026, 21:11): every chapter is closed by default.
  const isOpen = (code) => !!ql || !!open[code];

  const rows = [];
  view.forEach((ch) => {
    const chItems = ch.subs.flatMap((sb) => sb.items);
    rows.push(tr_("c" + ch.code, "ch", groupCells(ch, chItems, []), () => toggle(ch.code)));
    if (isOpen(ch.code)) {
      ch.subs.forEach((sb) => {
        rows.push(tr_("s" + sb.code, "sb", groupCells(sb, sb.items, [ch.code]), () => toggle(sb.code)));
        const nk = "notes:" + sb.code;
        if (isOpen(sb.code) && (sb.notes || []).length) {
          rows.push(tr_("n" + sb.code, "nt", {
            cmd: html`<button type="button" className="ctlIco" onClick=${() => toggle(nk)}><${isOpen(nk) ? ChevronDown : (he ? ChevronLeft : ChevronRight)} size=${16} /></button>`,
            desc: html`<span>${t("notesGroup")} <span className="num">(${sb.notes.length})</span></span>`,
          }, () => toggle(nk)));
          if (isOpen(nk)) sb.notes.forEach((it) => rows.push(tr_("nt" + it.code, "ntl", {
            code: html`<span className="code">${it.code}</span>`,
            desc: html`<button type="button" className="ctlDesc" dir="auto" title=${t("fullDesc")} onClick=${() => setDescFor(it)}>${name(it)}</button>`,
          })));
        }
        // Handover is kept on chapter and sub-chapter rows, never per BOQ line.
        if (!isOpen(sb.code) || (shown.length === 1 && has("handover"))) return;
        // Sub-groups by kind of item (her rule 21.12.2026): the group's row
        // stands where its first line was, its lines under it when open.
        const gOf = {};
        (sb.groups || []).forEach((g) => g.members.forEach((c) => { gOf[c] = g; }));
        const done = {};
        const renderItem = (it, parents, inG) => {
          const cells = itemCells(it, parents);
          const sk = splitKeys(it.code);
          const spk = "split:" + it.code;
          if (sk.length > 1) cells.cmd = html`<button type="button" className="ctlIco" title=${t("marks")} onClick=${() => toggle(spk)}><${isOpen(spk) ? ChevronDown : (he ? ChevronLeft : ChevronRight)} size=${16} /></button>`;
          if (picks("orders")) cells.cmd = html`<button type="button" className="ctlIco" title=${t("addOrder")} onClick=${() => addOrder(it.code)}><${Plus} size=${16} /></button>`;
          rows.push(tr_("i" + it.code, "it" + (inG ? " ing" : "") + (rowOf(it.code).cancelled ? " cx" : ""), cells));
          if (sk.length > 1 && isOpen(spk)) {
            const by = latestSubs();
            sk.forEach((k) => {
              const x = by[k] || {};
              const id = splitId(it.code, k);
              rows.push(tr_("sp" + id, "spl", {
                mark: x.typeId ? html`<span className="code">${x.typeId}</span>` : "",
                desc: html`<span className="sm" dir="auto">${x.itemDescription || x.modelCode || subLabel(x)}</span>`,
                img: (() => {
                  // The tracker's picture when the submittal has a row of its own there.
                  const src = (x.lliKey && lliOf(x.lliKey).image) || (x.image && x.image.thumb);
                  return src ? html`<img className="ctlThumb" src=${src} alt="" />` : "";
                })(),
                unit: it.unit || "",
                qtyBoq: html`<input className="ctlIn ltr" inputMode="decimal" title=${t("splitQty")} value=${((doc.splits || {})[id] || {}).qty ?? ""}
                  onChange=${(e) => { const v = e.target.value.replace(/[^\d.\-]/g, ""); setRec("splits", id, "qty", v, { id, code: it.code, key: k }); }} />`,
                sub: pill(subMap["sb:" + k]),
              }));
            });
          }
          if (picks("orders")) ordersOf(it.code).forEach((o) => rows.push(tr_("o" + o.id, "ord", orderCells(o, it))));
        };
        sb.items.forEach((it) => {
          const g = gOf[it.code];
          if (!g) return renderItem(it, [sb.code, ch.code]);
          if (done[g.code]) return;
          done[g.code] = true;
          const members = sb.items.filter((x) => gOf[x.code] === g);
          const gc = groupCells(g, members, [sb.code, ch.code]);
          gc.code = html`<span className="sm">${members.length} ${t("lines")}</span>`;
          rows.push(tr_("g" + g.code, "gp", gc, () => toggle(g.code)));
          if (isOpen(g.code)) members.forEach((m) => renderItem(m, [g.code, sb.code, ch.code], true));
        });
      });
    }
    if (isOpen(ch.code)) starsOf(ch.code).forEach((x) => rows.push(tr_("st" + x.id, "star", {
      cmd: html`<button type="button" className="ctlIco ctlStar" title=${t("starNote")} onClick=${() => setStarFor(x)}><${Star} size=${16} strokeWidth=${1.75} /></button>`,
      code: x.boqLink === "vo" ? html`<span className="sm">VO</span>` : "",
      desc: html`<button type="button" className="ctlDesc" dir="auto" title=${t("starNote")} onClick=${() => setStarFor(x)}>${x.typeId || x.itemDescription || t("starTitle")}</button>`,
      sub: pill(subMap["sb:" + x.category + ":" + x.seq]),
    })));
    // Change orders: a yellow row at the end of every chapter, with +.
    if (picks("changes")) {
      const vos = vosOf(ch.code);
      rows.push(tr_("vh" + ch.code, "voHead", {
          cmd: html`<button type="button" className="ctlIco" title=${t("addVo")} onClick=${() => addVo(ch.code)}><${Plus} size=${16} /></button>`,
          code: html`<span className="code">${ch.code} VO</span>`,
          desc: html`<span>${t("voRow")}${vos.length ? html` <span className="num">(${vos.length})</span>` : null}</span>`,
        }));
      vos.forEach((v) => rows.push(tr_("v" + v.id, "vo", voCells(v))));
    }
  });

  const labelOf = (c) => tr(L[c], he);
  const histList = histFor ? ((doc.history || {})[histFor] || []).slice().reverse() : [];
  const noteList = noteFor ? ((doc.notes || {})[noteFor] || []).slice() : [];   // oldest first (D-020)
  const showVal = (f, v) => {
    if (v == null || v === "") return "—";
    if (DATE_FIELDS.has(f)) return fmtDate(v);
    if (f === "progress") return v + "%";
    if (MONEY_FIELDS.has(f)) return fmtMoney(v);
    if (f === "cancelled") return v ? t("cancelled") : (he ? "פעיל" : "Active");
    if (f === "form") return v && typeof v === "object" ? (v.approved ? "טופס מאושר" : "טופס נשמר") + (v.subject ? ": " + v.subject : "") : String(v);
    if (f === "status") { const s = VO_STATUS.find((x) => x.key === v); return s ? (he ? s.he : s.en) : v; }
    if (HO_FIELDS.includes(f)) { const s = HO_STATUS.find((x) => x.key === v); return s ? (he ? s.he : s.en) : v; }
    if (f === "removed") return v ? "✓" : "—";
    return typeof v === "number" ? fmtNum(v) : String(v);
  };
  const histTitle = (k) => (String(k).indexOf("order:") === 0 ? t("orderOf") : String(k).indexOf("vo:") === 0 ? "VO" : k);

  return html`<div className="ctl" dir=${he ? "rtl" : "ltr"}><style>${css}</style>
    <${CtlGauge} he=${he} />
    <div className="ctlTop">
      <div className="ctlSearch"><${Search} size=${16} strokeWidth=${1.75} /><input value=${q} placeholder=${t("search")} onChange=${(e) => setQ(e.target.value)} /></div>
      <div className="ctlTabs">
        ${TABS.map((x) => { const on = x.key === "all" ? !picked.length : picked.includes(x.key); return html`<button key=${x.key} type="button" className=${"ctlTab " + (on ? "on" : "")}
            aria-pressed=${on} style=${on ? { background: tint(x.color, 0.12), color: x.color } : undefined} onClick=${() => pickTab(x.key)}>
          <${x.icon} size=${20} strokeWidth=${1.75} color=${x.color} />
          <span>${tr(x.label, he)}</span>
        </button>`; })}
      </div>
      <div className="ctlTools">
        <span className="ctlSave">${saveState === "saving" ? t("saving") : saveState === "saved" ? t("saved") + " ✓" : ""}</span>
        <button type="button" className="ctlBtn" onClick=${() => setOpen(allCodes(true))}>${t("openAll")}</button>
        <button type="button" className="ctlBtn" onClick=${() => setOpen(allCodes(false))}>${t("closeAll")}</button>
      </div>
    </div>
    ${err ? html`<p className="ctlErr">${err}</p>` : null}
    ${tree.length && !hasPrice && has("budget") ? html`<p className="ctlInfo">${t("noPrice")}</p>` : null}
    ${!tree.length ? html`<p className="ctlEmpty">${t("noBoq")}</p>` : html`
    <div className="ctlWrap">
      <table className="ctlT" style=${{ minWidth: cols.reduce((n, c) => n + (WIDTH[c] || 240), 0) }}>
        <colgroup>${cols.map((c) => html`<col key=${c} style=${WIDTH[c] ? { width: WIDTH[c] } : undefined} />`)}</colgroup>
        <thead>
          <tr className="band">${bands.map((b, i) => (b.g
            ? html`<th key=${i} colSpan=${b.span} style=${{ background: soft(TAB[GROUPS[b.g].tab].color, 0.16), color: TAB[GROUPS[b.g].tab].color, boxShadow: "inset 0 -2px 0 " + TAB[GROUPS[b.g].tab].color }}>${tr(L.g[b.g], he)}</th>`
            : html`<th key=${i} colSpan=${b.span} className=${"blank" + (i === 0 ? " fz" : "")} style=${i === 0 ? fzStyle("cmd") : undefined}></th>`))}</tr>
          <tr className="cols" ref=${headRef}>${cols.map((c) => html`<th key=${c} className=${fzCls(c)} style=${fzStyle(c)}>${labelOf(c)}${c === "qtyGap" ? html`<div className="sm" style=${{ color: "#dfe6ea" }}>PMO−BOQ</div>` : null}</th>`)}</tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`}
    ${imgFor ? html`<div className="ctlScrim" onClick=${() => setImgFor(null)}>
      <div className="ctlGal" onClick=${(e) => e.stopPropagation()}>
        ${imgFor.map((p, i) => html`<figure key=${i}><img className="ctlBig" src=${p.src} alt="" /><figcaption>${p.cap}</figcaption></figure>`)}
        <div className="foot"><button type="button" className="ctlBtn" onClick=${() => setImgFor(null)}>${t("close")}</button></div>
      </div></div>` : null}
    ${noteFor ? html`<div className="ctlScrim" onClick=${() => setNoteFor(null)}>
      <div className="ctlModal" onClick=${(e) => e.stopPropagation()}>
        <h3>${t("notes")}</h3><div className="sub code">${noteFor}</div>
        <div className="body">
          ${noteList.length ? html`<ul className="ctlLog">${noteList.map((n) => html`<li key=${n.id}><div className="meta">${fmtStamp(n.at)}${n.by ? " · " + n.by : ""}</div>${n.t}</li>`)}</ul>` : html`<p className="ctlEmpty">${t("noteEmpty")}</p>`}
          <textarea className="ctlNoteIn" value=${noteText} placeholder=${t("noteAdd")} onChange=${(e) => setNoteText(e.target.value)}></textarea>
        </div>
        <div className="foot">
          <button type="button" className="ctlBtn ctlPrimary" onClick=${() => { addNote(noteFor, noteText); setNoteText(""); }}>${t("add")}</button>
          <button type="button" className="ctlBtn" onClick=${() => setNoteFor(null)}>${t("close")}</button>
        </div>
      </div></div>` : null}
    ${ciFor ? html`<${CiSheet} key=${ciFor.id || "new"} he=${he} shell=${printShell} rec=${ciFor.id ? (doc.vos || {})[ciFor.id] : null}
        no=${ciFor.id ? ((doc.vos || {})[ciFor.id] || {}).no : nextVoNo(ciFor.ch).no}
        chName=${(() => { const c = (boqData && boqData.chapters || []).find((x) => String(x.code) === String(ciFor.ch)); return c ? c.code + " · " + (c.he || c.en || "") : ""; })()}
        projectName=${projectName} markup=${projectMarkup} logo=${printLogo} email=${currentEmail}
        onSave=${saveCi} onApprove=${() => approveCi(true)} onUnapprove=${() => approveCi(false)}
        onDelete=${() => { setRec("vos", ciFor.id, "removed", true); setCiFor(null); }}
        onClose=${() => setCiFor(null)} />` : null}
    ${descFor ? html`<div className="ctlScrim" onClick=${() => setDescFor(null)}>
      <div className="ctlModal" onClick=${(e) => e.stopPropagation()}>
        <h3>${t("fullTitle")}</h3><div className="sub code">${descFor.code}${descFor.unit ? " · " + descFor.unit : ""}${descFor.qty != null ? " · " + fmtNum(descFor.qty) : ""}</div>
        <div className="body">
          ${descFor.he ? html`<div className="ctlFullLbl">${t("boqHe")}</div><p className="ctlFull" dir="rtl">${descFor.he}</p>` : null}
          ${descFor.en && descFor.en !== descFor.he ? html`<div className="ctlFullLbl">${t("boqEn")}</div><p className="ctlFull" dir="ltr">${descFor.en}</p>` : null}
          <div className="ctlFullLbl">${t("shortLbl")}</div>
          <input className="ctlIn" dir="auto" style=${{ textAlign: "start" }} value=${rowOf(descFor.code).short || ""} placeholder=${shortOf(descFor).src === "own" ? "" : shortOf(descFor).text}
            onChange=${(e) => setField(descFor.code, "short", e.target.value)} />
          <div className="sm" style=${{ marginTop: 4, color: "#9a9da5", fontSize: 12 }}>${t("shortHint")}</div>
          ${onCreateSubmittal ? html`<button type="button" className="ctlBtn" style=${{ marginTop: 10, marginInlineEnd: 8, fontWeight: 600, color: "#354D61" }}
            onClick=${() => { const d = descFor; setDescFor(null); onCreateSubmittal({ code: d.code, text: (rowOf(d.code).short || shortOf(d).text || d.he || d.en || "") }); }}>+ ${t("newSub")}</button>` : null}
          <button type="button" className="ctlBtn" style=${{ marginTop: 10, color: rowOf(descFor.code).cancelled ? undefined : "#B94A48" }}
            onClick=${() => setField(descFor.code, "cancelled", rowOf(descFor.code).cancelled ? "" : true)}>${t(rowOf(descFor.code).cancelled ? "uncancel" : "cancel")}</button>
          ${(() => {
            const code = descFor.code;
            const by = latestSubs();
            const own = ownSubs(code);
            const linked = listOf(rowOf(code).sbLinks);
            const keys = subKeysOf(code);
            const sdOwn = (sdRows || {})[code] && !(sdRows || {})[code].removed;
            const sdLinked = listOf(rowOf(code).sdLinks).filter((k) => k !== code);
            const setList = (f, arr) => setField(code, f, arr.join(","));
            const freeSubs = Object.keys(by).filter((k) => keys.indexOf(k) < 0)
              .sort((a, b) => subLabel(by[a]).localeCompare(subLabel(by[b])));
            const freeSd = Object.keys(sdRows || {}).filter((k) => !(sdRows[k] || {}).removed && k !== code && sdLinked.indexOf(k) < 0).sort();
            const line = (label, st, onX) => html`<div className="ctlLink"><span dir="auto">${label}</span>${pill(st)}
              ${onX ? html`<button type="button" className="ctlIco" title=${t("unlink")} onClick=${onX}><${Trash2} size=${14} /></button>` : html`<span className="sm" style=${{ color: "#9a9da5" }}>${t("linkOwn")}</span>`}</div>`;
            return html`
              <div className="ctlFullLbl" style=${{ marginTop: 14 }}>${t("linkedSub")}</div>
              ${keys.length ? keys.map((k) => html`<div key=${k}>${line(subLabel(by[k]) || k, subMap["sb:" + k], own.indexOf(k) >= 0 ? null : () => setList("sbLinks", linked.filter((x) => x !== k)))}</div>`) : html`<div className="sm" style=${{ color: "#9a9da5" }}>${t("linkNone")}</div>`}
              <select className="ctlIn" value="" style=${{ marginTop: 6 }} onChange=${(e) => { if (e.target.value) setList("sbLinks", linked.concat([e.target.value])); }}>
                <option value="">${t("linkAdd")}</option>
                ${freeSubs.map((k) => html`<option key=${k} value=${k}>${subLabel(by[k])}</option>`)}
              </select>
              <div className="ctlFullLbl" style=${{ marginTop: 14 }}>${t("linkedSd")}</div>
              ${sdOwn ? line(sdLabel(code), sdStatusOf(sdRows, sdApprovals, code), null) : null}
              ${sdLinked.map((k) => html`<div key=${k}>${line(sdLabel(k), sdStatusOf(sdRows, sdApprovals, k), () => setList("sdLinks", sdLinked.filter((x) => x !== k)))}</div>`)}
              ${!sdOwn && !sdLinked.length ? html`<div className="sm" style=${{ color: "#9a9da5" }}>${t("linkNone")}</div>` : null}
              <select className="ctlIn" value="" style=${{ marginTop: 6 }} onChange=${(e) => { if (e.target.value) setList("sdLinks", sdLinked.concat([e.target.value])); }}>
                <option value="">${t("linkAddSd")}</option>
                ${freeSd.map((k) => html`<option key=${k} value=${k}>${sdLabel(k)}</option>`)}
              </select>
              <div className="sm" style=${{ marginTop: 4, color: "#9a9da5", fontSize: 12 }}>${t("linkHint")}</div>`;
          })()}
        </div>
        <div className="foot"><button type="button" className="ctlBtn" onClick=${() => setDescFor(null)}>${t("close")}</button></div>
      </div></div>` : null}
    ${starFor ? html`<div className="ctlScrim" onClick=${() => setStarFor(null)}>
      <div className="ctlModal" onClick=${(e) => e.stopPropagation()}>
        <h3>${t(starFor.boqLink === "vo" ? "starVo" : "starTitle")}</h3>
        <div className="sub">${starFor.typeId || starFor.itemDescription || ""}${" · Rev." + (Number(starFor.rev) || 0)}</div>
        <div className="body">
          <div className="ctlFullLbl">${t("starNote")}</div>
          <p className="ctlFull" dir="auto">${String(starFor.linkNote || "").trim() || t("noNote")}</p>
        </div>
        <div className="foot"><button type="button" className="ctlBtn" onClick=${() => setStarFor(null)}>${t("close")}</button></div>
      </div></div>` : null}
    ${histFor ? html`<div className="ctlScrim" onClick=${() => setHistFor(null)}>
      <div className="ctlModal" onClick=${(e) => e.stopPropagation()}>
        <h3>${t("hist")}</h3><div className="sub code">${histTitle(histFor)}</div>
        <div className="body">
          ${histList.length ? html`<ul className="ctlLog">${histList.map((h) => html`<li key=${h.id}><b>${tr(L.fields[h.f], he) || h.f}</b>: <span className="num">${showVal(h.f, h.from)}</span> ${he ? "←" : "→"} <span className="num">${showVal(h.f, h.to)}</span><div className="meta">${fmtStamp(h.at)}${h.by ? " · " + h.by : ""}</div></li>`)}</ul>` : html`<p className="ctlEmpty">${t("histEmpty")}</p>`}
        </div>
        <div className="foot"><button type="button" className="ctlBtn" onClick=${() => setHistFor(null)}>${t("close")}</button></div>
      </div></div>` : null}
  </div>`;
}

// =============================================================================
//  Change instruction form (22.12.2026, her calls):
//    • filled in a popup laid out like the printed page, opened with the "+"
//      on a chapter's change-order row in the changes tab;
//    • its values go into the control table from the first save (number,
//      subject, date, requested amount) and stay editable until the form is
//      approved; approval locks them. Deleting is always possible;
//    • numbered VO-99.<chapter>.<3 digits>, per chapter, never reused;
//    • base price and the contractor's markup are typed here but are never
//      printed: the page shows the unit price with the markup in it.
// =============================================================================
export const voLabel = (no) => {
  const s = String(no || "");
  const m = /^VO-(\d+)\.(\d+)$/.exec(s);
  return m ? `VO-99.${m[1]}.${m[2]}` : s;
};
const CI_UNITS = ["יח'", "מ\"א", "מ\"ר", "מ\"ק", "קומפ'", "ק\"ג", "טון", "שעה"];
const ciR = (n) => Math.round((Number(n) || 0) * 100) / 100;
const ciUnitPrice = (l, markup) => ciR((Number(l.base) || 0) * (1 + (l.noMarkup ? 0 : (Number(markup) || 0)) / 100));
const ciLineSum = (l, markup) => ciR((Number(l.qty) || 0) * ciUnitPrice(l, markup));
export const ciTotal = (f, markup) => ciR(((f && f.lines) || []).reduce((s, l) => s + ciLineSum(l, markup), 0));
const ciMoney = (n) => "₪" + Math.round(Number(n) || 0).toLocaleString("en-US");
const ciDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || "")); return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : ""; };
const ciEsc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ciNew = () => ({ id: uid() });

// 22.12.26 — one format: the change instruction prints on the same house
// paper as the submittal (frame, colour, footer, three-part stamp, from
// "הגדרות הדפסת מסמכים"), with the same header: logo on the start side, title
// in the middle, number box on the end side. `shell` comes from the dashboard;
// without it (tests) the sheet is drawn with the plain defaults.
export function ciPrintHtml({ no, form, projectName, markup, logo, by, shell }) {
  const f = form || {};
  const lines = (f.lines || []).filter((l) => String(l.desc || "").trim() || Number(l.qty));
  const notes = (f.notes || []).filter((n) => String(n.text || "").trim());
  const docs = (f.docs || []).filter((d) => String(d.title || d.name || "").trim());
  const now = new Date();
  const stamp = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()}`;
  const sh = shell || {};
  const accent = (sh.brand && sh.brand.accent) || "#354d61";
  const lblBg = /^#[0-9a-f]{6}$/i.test(accent) ? `${accent}1f` : "#e8ecef";
  const logoSrc = logo || (sh.brand && sh.brand.logoUrl) || "";
  const css = `${sh.sheetCss ? sh.sheetCss({ landscape: false, accent }) : "@page{size:A4;margin:12mm}*{box-sizing:border-box}.page{border:1.5px solid " + accent + ";border-radius:12px;padding:18px 20px}"}
body{font-family:'DM Sans',Rubik,Arial,sans-serif;color:#1e2c38;margin:0;direction:rtl;font-size:10px}
.hdr{display:flex;align-items:center;gap:12px;border-bottom:2px solid ${accent};padding:4px 0 12px;margin-bottom:4px;min-height:76px}
.hdr .side{width:168px;flex:0 0 168px;display:flex;align-items:center}.hdr .logo{max-height:56px;max-width:168px;object-fit:contain}
.hdr .mid{flex:1;text-align:center}.hdr .ttl{font-size:18px;font-weight:800;color:${accent};letter-spacing:.6px}
.hdr .no{width:168px;flex:0 0 168px;border:1px solid ${accent};border-radius:6px;padding:7px 10px;text-align:center}
.hdr .no b{display:block;font-size:9px;color:${accent};letter-spacing:.4px}.hdr .no span{font-size:12px;font-weight:800}
.bar{background:${accent};color:#fff;text-align:center;font-weight:700;font-size:9.5px;letter-spacing:.5px;padding:2px 0;margin:7px 0 0}
table{width:100%;border-collapse:collapse;font-size:11px}td,th{border:1px solid #cfd6e0;padding:3px 7px;height:17px}th{background:${lblBg};font-weight:700}
.info th{width:17%;text-align:right;white-space:nowrap}.info td{text-align:center}.price th{text-align:center}.price td{text-align:center}.price td.d{text-align:right}
.price tr.tot td{font-weight:700;background:${lblBg}}.notes{border:1px solid #cfd6e0;padding:6px 10px;font-size:11px;line-height:1.6}
.by{text-align:center;color:#6b7280;font-size:10px;margin-top:10px}.foot{display:flex;justify-content:space-between;color:#9aa3ad;font-size:9px;margin-top:6px}
.footTxt{font-size:9px;color:#6b7280;text-align:center;white-space:pre-line;margin-bottom:5px}`;
  const rows = lines.map((l) => `<tr><td class="d">${ciEsc(l.desc)}</td><td>${ciEsc(l.unit)}</td><td>${ciEsc(l.qty)}</td><td><bdi dir="ltr">${ciMoney(ciUnitPrice(l, markup))}</bdi></td><td><bdi dir="ltr">${ciMoney(ciLineSum(l, markup))}</bdi></td><td>${ciEsc(l.remark)}</td></tr>`).join("");
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>${ciEsc(voLabel(no))}</title><style>${css}</style></head><body>${ciWrap(sh, stamp, `
<div class="hdr"><div class="side">${logoSrc ? `<img class="logo" src="${ciEsc(logoSrc)}" alt="">` : ""}</div><div class="mid"><div class="ttl">הוראת שינוי</div></div><div class="no"><b>מס' סעיף</b><span dir="ltr">${ciEsc(voLabel(no))}</span></div></div>
<div class="bar">פרטי הפרויקט</div><table class="info"><tr><th>שם הפרויקט</th><td>${ciEsc(projectName)}</td><th>תאריך</th><td>${ciEsc(ciDate(f.date))}</td></tr><tr><th>נושא</th><td colspan="3">${ciEsc(f.subject)}</td></tr></table>
${notes.length ? `<div class="bar">הערות</div><div class="notes">${notes.map((n, i) => `<div>${i + 1}. ${ciEsc(n.text)}</div>`).join("")}</div>` : ""}
<div class="bar">טבלת תמחור</div><table class="price"><tr><th style="width:34%">תיאור</th><th>יחידת מידה</th><th>כמות</th><th>מחיר יחידה</th><th>סה"כ</th><th style="width:18%">הערות</th></tr>${rows}
<tr class="tot"><td class="d" colspan="4">סה"כ מחיר לא כולל מע"מ</td><td><bdi dir="ltr">${ciMoney(ciTotal(f, markup))}</bdi></td><td></td></tr></table>
${docs.length ? `<div class="bar">מסמכים מצורפים</div><table>${docs.map((d) => `<tr><td>${ciEsc(d.title)}</td><td style="width:40%;text-align:center">${ciEsc(d.name)}</td></tr>`).join("")}</table>` : ""}
<div class="by">הופק ע"י: ${ciEsc(by || "")} · ${ciEsc(ciDate(f.date))}</div>`)}</body></html>`;
}
// The sheet around the form: the dashboard's house paper when it is handed in,
// else a plain frame with the same three-part stamp.
function ciWrap(sh, stamp, inner) {
  const stamp3 = `<span><bdi dir="ltr">${stamp}</bdi></span><span>הופק ע"י BiNA</span><span><bdi dir="ltr">1/1</bdi></span>`;
  const b = sh.brand || {};
  const foot = `${b.footerText ? `<div class="footTxt">${ciEsc(b.footerText)}</div>` : ""}${b.footerImg ? `<div class="footImg"><img src="${b.footerImg}" alt=""></div>` : ""}`;
  if (sh.staticPage) return sh.staticPage(inner, { flow: true, stampHtml: stamp3, footHtml: foot });
  return `<div class="page">${inner}</div><div class="foot">${stamp3}</div>`;
}
function ciPrint(o) {
  const ifr = document.createElement("iframe");
  ifr.style.cssText = "position:fixed;width:0;height:0;border:0;left:-9999px";
  document.body.appendChild(ifr);
  const d = ifr.contentDocument;
  d.open(); d.write(ciPrintHtml(o)); d.close();
  setTimeout(() => { try { ifr.contentWindow.focus(); ifr.contentWindow.print(); } catch (e) {} setTimeout(() => ifr.remove(), 4000); }, 500);
}

export function CiSheet({ he, no, chName, rec, projectName, markup, logo, shell, email, onSave, onApprove, onUnapprove, onDelete, onClose }) {
  const start = (rec && rec.form) || {
    subject: (rec && rec.desc) || "", date: (rec && rec.subDate) || today(), requestedBy: "",
    notes: [ciNew()], lines: [{ ...ciNew(), unit: CI_UNITS[0] }], docs: [],
  };
  const [f, setF] = useState(() => JSON.parse(JSON.stringify(start)));
  const [dirty, setDirty] = useState(!rec);
  const locked = !!(rec && rec.form && rec.form.approved);
  const set = (k, v) => { setF({ ...f, [k]: v }); setDirty(true); };
  const setIn = (k, i, field, v) => set(k, f[k].map((x, j) => (j === i ? { ...x, [field]: v } : x)));
  const add = (k, seed) => set(k, (f[k] || []).concat([{ ...ciNew(), ...(seed || {}) }]));
  const del = (k, i) => set(k, f[k].filter((_, j) => j !== i));
  const total = ciTotal(f, markup);
  const inp = (v, on, o = {}) => html`<input className=${"ciIn " + (o.cls || "")} dir=${o.dir || "auto"} value=${v ?? ""} disabled=${locked} placeholder=${o.ph || ""}
      inputMode=${o.num ? "decimal" : undefined} onChange=${(e) => on(o.num ? e.target.value.replace(/[^\d.]/g, "") : e.target.value)} />`;
  const ask = (msg) => typeof window === "undefined" || window.confirm(msg);
  const close = () => { if (dirty && !locked && !ask("לסגור בלי לשמור?")) return; onClose(); };
  return html`<div className="ctlScrim" onClick=${close}>
    <div className="ciSheet" dir="rtl" onClick=${(e) => e.stopPropagation()}>
      <div className="ciPage">
        <div className="ciHdr">
          ${logo ? html`<img className="ciLogo" src=${logo} alt="" />` : html`<div></div>`}
          <div className="ciTtl">הוראת שינוי<small>${chName || ""}</small></div>
          <div className="ciNo"><b>מס' סעיף</b><span dir="ltr">${voLabel(no)}</span><small>${locked ? "מאושר" : rec ? "טיוטה" : "חדש"}</small></div>
        </div>
        <div className="ciBar">פרטי הפרויקט</div>
        <table className="ciInfo"><tbody>
          <tr><th>שם הפרויקט</th><td>${projectName || ""}</td><th>תאריך</th><td>${locked ? ciDate(f.date) : html`<input className="ciIn" type="date" value=${f.date || ""} onChange=${(e) => set("date", e.target.value)} />`}</td></tr>
          <tr><th>נושא</th><td colSpan="3">${inp(f.subject, (v) => set("subject", v), { ph: "נושא הוראת השינוי" })}</td></tr>
        </tbody></table>
        <div className="ciBar">הערות</div>
        <div className="ciNotes">
          ${(f.notes || []).map((n, i) => html`<div className="ciNote" key=${n.id}><span>${i + 1}.</span>${inp(n.text, (v) => setIn("notes", i, "text", v), { ph: "הערה" })}
            ${locked ? null : html`<button type="button" className="ctlIco" title="מחיקת שורה" onClick=${() => del("notes", i)}><${Trash2} size=${13} /></button>`}</div>`)}
          ${locked ? null : html`<button type="button" className="ciAdd" onClick=${() => add("notes")}><${Plus} size=${13} /> הערה</button>`}
        </div>
        <div className="ciBar">טבלת תמחור</div>
        <table className="ciPrice"><thead><tr><th style=${{ width: "30%" }}>תיאור</th><th>יחידת מידה</th><th>כמות</th><th>מחיר יחידה</th><th>סה"כ</th><th style=${{ width: "17%" }}>הערות</th>${locked ? null : html`<th className="x"></th>`}</tr></thead>
          <tbody>
            ${(f.lines || []).map((l, i) => html`<tr key=${l.id}>
              <td>${inp(l.desc, (v) => setIn("lines", i, "desc", v), { ph: "תיאור העבודה" })}</td>
              <td><select className="ciIn" value=${l.unit || CI_UNITS[0]} disabled=${locked} onChange=${(e) => setIn("lines", i, "unit", e.target.value)}>${CI_UNITS.map((u) => html`<option key=${u} value=${u}>${u}</option>`)}</select></td>
              <td>${inp(l.qty, (v) => setIn("lines", i, "qty", v), { num: true, dir: "ltr", cls: "c" })}</td>
              <td className="ciUp"><b dir="ltr">${ciMoney(ciUnitPrice(l, markup))}</b>
                <div className="ciBase" title="לא מודפס"><span>בסיס</span>${inp(l.base, (v) => setIn("lines", i, "base", v), { num: true, dir: "ltr", cls: "c" })}
                  <label><input type="checkbox" checked=${!l.noMarkup} disabled=${locked} onChange=${(e) => setIn("lines", i, "noMarkup", !e.target.checked)} /> ${Number(markup) || 0}%</label></div></td>
              <td dir="ltr" className="ciSum">${ciMoney(ciLineSum(l, markup))}</td>
              <td>${inp(l.remark, (v) => setIn("lines", i, "remark", v))}</td>
              ${locked ? null : html`<td className="x"><button type="button" className="ctlIco" title="מחיקת שורה" onClick=${() => del("lines", i)}><${Trash2} size=${13} /></button></td>`}
            </tr>`)}
            <tr className="ciTot"><td colSpan="4">סה"כ מחיר לא כולל מע"מ</td><td dir="ltr">${ciMoney(total)}</td><td colSpan=${locked ? 1 : 2}></td></tr>
          </tbody></table>
        ${locked ? null : html`<button type="button" className="ciAdd" onClick=${() => add("lines", { unit: CI_UNITS[0] })}><${Plus} size=${13} /> שורה</button>`}
        <p className="ciHint">מחיר הבסיס ורווח הקבלן לא מודפסים. בדף המודפס מופיע מחיר היחידה בלבד.</p>
        <div className="ciBar">מסמכים מצורפים</div>
        <div className="ciNotes">
          ${(f.docs || []).map((d, i) => html`<div className="ciNote doc" key=${d.id}>${inp(d.title, (v) => setIn("docs", i, "title", v), { ph: "שם המסמך" })}${inp(d.name, (v) => setIn("docs", i, "name", v), { ph: "שם הקובץ", dir: "ltr" })}
            ${locked ? null : html`<button type="button" className="ctlIco" title="מחיקת שורה" onClick=${() => del("docs", i)}><${Trash2} size=${13} /></button>`}</div>`)}
          ${locked ? null : html`<button type="button" className="ciAdd" onClick=${() => add("docs")}><${Plus} size=${13} /> מסמך</button>`}
        </div>
        <div className="ciBy">הופק ע"י: ${(rec && rec.form && rec.form.by) || email || ""}${locked && rec.form.approvedAt ? html` · אושר ${ciDate(rec.form.approvedAt)}${rec.form.approvedBy ? " ע\"י " + rec.form.approvedBy : ""}` : null}</div>
      </div>
      <div className="ciFoot">
        ${locked ? null : html`<button type="button" className="ctlBtn ctlPrimary" disabled=${!String(f.subject || "").trim()} onClick=${() => { onSave({ ...f, by: (rec && rec.form && rec.form.by) || email || "" }, total); setDirty(false); }}>${rec ? "שמירה" : "שמירה והכנסה לטבלה"}</button>`}
        ${rec && !locked ? html`<button type="button" className="ctlBtn" disabled=${dirty} title=${dirty ? "קודם שומרים" : ""} onClick=${() => { if (ask("לאשר את הטופס? הערכים בטבלת השליטה יינעלו.")) onApprove(); }}>אישור הטופס</button>` : null}
        ${locked ? html`<button type="button" className="ctlBtn" onClick=${() => { if (ask("לבטל את האישור ולפתוח את הטופס לעריכה?")) onUnapprove(); }}>ביטול אישור</button>` : null}
        <button type="button" className="ctlBtn" disabled=${!rec || dirty} onClick=${() => ciPrint({ no, form: f, projectName, markup, logo, shell, by: (rec && rec.form && rec.form.by) || email })}>הדפסה</button>
        ${rec ? html`<button type="button" className="ctlBtn ciDel" onClick=${() => { if (ask("למחוק את הוראת השינוי?")) onDelete(); }}>מחיקה</button>` : null}
        <button type="button" className="ctlBtn" onClick=${close}>סגירה</button>
      </div>
    </div></div>`;
}

// 22.12.2026 — her call: the control table shows a gauge too. What fills it
// is not decided yet, so it is drawn empty and says so; nothing is computed.
const GAUGE_R = 62, GAUGE_W = 13;
export function CtlGauge({ he, value = null, label }) {
  const L = Math.PI * GAUGE_R;
  const has = typeof value === "number" && isFinite(value);
  const pct = has ? Math.max(0, Math.min(100, value)) : 0;
  const arc = `M ${GAUGE_W / 2} ${GAUGE_R + GAUGE_W / 2} A ${GAUGE_R} ${GAUGE_R} 0 0 1 ${2 * GAUGE_R + GAUGE_W / 2} ${GAUGE_R + GAUGE_W / 2}`;
  const w = 2 * GAUGE_R + GAUGE_W, h = GAUGE_R + GAUGE_W;
  return html`<div className="ctlGauge">
    <svg width=${w} height=${h} viewBox=${`0 0 ${w} ${h}`} aria-hidden="true">
      <path d=${arc} fill="none" stroke="#dde5e8" strokeWidth=${GAUGE_W} strokeLinecap="round" />
      ${has ? html`<path d=${arc} fill="none" stroke="#354d61" strokeWidth=${GAUGE_W} strokeLinecap="round" strokeDasharray=${`${(L * pct) / 100} ${L}`} />` : null}
    </svg>
    <div className="ctlGaugeVal">${has ? Math.round(pct) + "%" : "\u2013"}</div>
    <div className="ctlGaugeLbl">${label || (he ? "\u05de\u05d7\u05d5\u05d2 \u05d8\u05d1\u05dc\u05ea \u05e9\u05dc\u05d9\u05d8\u05d4: \u05d4\u05de\u05e7\u05d5\u05e8 \u05d9\u05d9\u05e7\u05d1\u05e2 \u05d1\u05d4\u05de\u05e9\u05da" : "Control table gauge: source to be decided")}</div>
  </div>`;
}
