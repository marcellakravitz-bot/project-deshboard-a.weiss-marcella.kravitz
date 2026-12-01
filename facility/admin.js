// =============================================================================
//  facility/admin.js — תיק מתקן (Facility File). A. Weiss dashboard
//  facility build 9 · 01.12.2026 (site: build 343) — the service book's page
//    shows the supplier's name once, in the blue band.
//  facility build 8 · 01.12.2026 (site: build 341) — PDF and Excel on every
//    folder's list (the approvals folders, AS MADE, the service departments),
//    through the same report-details window as the rest of the site.
//  facility build 7 · 01.12.2026 (site: build 340) — the project contact of a
//    supplier is found by the company picked for it in the contacts, not by the
//    old company name left written on the contact.
//  facility build 6 · 01.12.2026 (site: build 339) — the service department's
//    contact line has its title, "איש קשר", like the three lines under it.
//  facility build 1 · 28.10.2026 (site: build 224)
//
//  The dashboard loads this file when the administrator opens the cube that
//  used to be "Contacts". Contacts now live INSIDE it, as chapter 1 — the
//  dashboard hands the existing contacts table in as `contactsNode`, unchanged.
//
//  The chapters, each a square button (her layout, 28.10.26; 06.11.26):
//    אנשי קשר                       the project's contacts editor (consultants,
//                                    subcontractors, suppliers…)
//    רשימת חומרי גמר                products picked from LLI; per product the
//                                    maintenance instructions, warranty, ת"י 755
//                                    and the service department (kept in the
//                                    suppliers' library); suppliers join contacts
//    אישורי מכון התקנים             checklist + add (921 is one of its lines)
//    אישורי מתכננים                 checklist + add + e-mail
//    אישורי קבלנים/מבצעים והצהרות   checklist + add + e-mail
//    אישור כבאות לאכלוס             checklist
//    תיקי מתקן – קבלני מערכות       checklist + add
//    תוכניות AS MADE                one tick per floor
//
//  Every row: V turns it green, "לא רלוונטי" greys it out and takes it out of
//  the count.
//
//  Storage: one row per project in public.facility_files (see
//  supabase/001_facility.sql), administrator only. Never app_state.
//  Saving follows the rule learned 14.10.26: write only what was edited, only
//  for the project that was loaded, and a run that has been overtaken stops.
// =============================================================================
import React, { useEffect, useMemo, useRef, useState } from "react";
import htm from "https://esm.sh/htm@3.1.1";
import {
  Phone, Layers, ShieldCheck, BadgeCheck, PenTool, HardHat, Flame, FolderOpen, Map as MapIcon,
  Plus, Mail, Copy, Trash2, Printer, Pencil, Save, ChevronDown, ChevronUp, X, ListPlus, Search, ArrowRight,
  FileText, FileSpreadsheet, ImagePlus, Wrench, Ban, Eye, Paperclip, Download, ExternalLink,
} from "lucide-react";
import { supabase, printSheetCss, printedStampText, supLibLoad, supLibFind, supLibSave, supLibHasService, supLibNorm, PrintLangAsk, imgAsk, imgPickProps, imgLibAdd } from "../sign.js";

const html = htm.bind(React.createElement);
const F = React.Fragment;   // a template with more than one root returns an array without keys
export const FACILITY_BUILD = "facility build 9 · 01.12.2026";
if (typeof console !== "undefined") console.info(FACILITY_BUILD);

// ----------------------------------------------------------------------------- the chapters
// 06.11.26 — no numbers on the folders; "ת"י 921 + אחריות ותחזוקה" is gone:
// its four documents are columns of the finishes list (picked from LLI), and
// 921 is a line of the standards institute's approvals.
const CHAPTERS = [
  { k: "contacts", he: "אנשי קשר", icon: Phone, color: "#0EA5E9", kind: "contacts" },
  { k: "finishes", he: "רשימת חומרי גמר", icon: Layers, color: "#8B5E3C", kind: "finishes" },
  // 06.11.26 — who to call, and for what, once the keys are handed over: one
  // line per supplier of the finishes list, filled from the suppliers' library.
  { k: "service", he: "פרטי מחלקת בדק", icon: Wrench, color: "#15803D", kind: "service" },
  { k: "standards", he: "אישורי מכון התקנים", icon: BadgeCheck, color: "#2563EB", kind: "check", add: "הוספת אישור מכון תקנים", due: true, files: true, items: [
    ["si-921", "921 – תגובה בשריפה של חומרי בנייה"],
    ["si-931", "931 – אטומי אש"], ["si-1001", "1001 – מיזוג אוויר"], ["si-1001-7", "1001-7 – מיזוג אוויר"],
    ["si-1212", "1212 – אישור התקנה"], ["si-1220", "1220 – גילוי אש"], ["si-1596", "1596 – ספרינקלרים"],
    ["si-1597", "1597 – כיבוי בגז"], ["si-2206", "2206 – גלגלונים"], ["si-integ", "אינטגרציה"],
    ["si-elec-run", "בדיקות חשמל להרצת מערכות"], ["si-ceil-load", "בדיקת העמסת תקרות"], ["si-hvac-water", "בדיקת מי מיזוג"],
  ] },
  { k: "designers", he: "אישורי מתכננים", icon: PenTool, color: "#7C3AED", kind: "check", add: "הוספת יועץ / מתכנן", mail: true, items: [
    ["ds-arch", "אדריכל מבצע"], ["ds-plumb", "יועץ אינסטלציה"], ["ds-acou", "יועץ אקוסטיקה"], ["ds-fire", "יועץ בטיחות אש"],
    ["ds-elec", "יועץ חשמל"], ["ds-hvac", "יועץ מיזוג אוויר"], ["ds-access", "יועץ נגישות"],
    ["ds-struct", "יועץ קונסטרוקציה ומדרגות"], ["ds-sustain", "יועץ קיימות"], ["ds-light", "יועץ תאורה"],
  ] },
  { k: "contractors", he: "אישורי קבלנים/מבצעים והצהרות", icon: HardHat, color: "#E8B10A", kind: "check", add: "הוספת קבלן / מבצע", mail: true, items: [
    ["ct-main", "קבלן ראשי – א. וייס"], ["ct-water", "קבלן מערכות מים וביוב"], ["ct-elec", "קבלן חשמל, בודק חשמל ולוחות חשמל"],
    ["ct-hvac", "קבלן מיזוג אוויר"], ["ct-curtain", "קבלן וילונות אש"], ["ct-firestop", "מבצע אטומי אש"],
  ] },
  { k: "fire", he: "אישור כבאות לאכלוס", icon: Flame, color: "#C0392B", kind: "check", items: [
    ["fd-safety", "אישור יועץ בטיחות"], ["fd-ops", "משטר הפעלות"],
  ] },
  { k: "systems", he: "תיקי מתקן – קבלני מערכות", icon: FolderOpen, color: "#EA7317", kind: "check", add: "הוספת קבלן מערכות", items: [
    ["sy-plumb", "תיק מתקן קבלן אינסטלציה"], ["sy-elec", "תיק מתקן קבלן חשמל"], ["sy-hvac", "תיק מתקן קבלן מיזוג אוויר"],
  ] },
  { k: "asmade", he: "תוכניות AS MADE", icon: MapIcon, color: "#0E7490", kind: "asmade", items: [
    ["am-build", "תוכניות בינוי"], ["am-fin", "תוכניות גמרים"], ["am-layout", "תוכניות העמדה"],
    ["am-ftc", "תוכניות FTC"], ["am-floor", "תוכניות ריצוף"], ["am-ceil", "תוכניות תקרה"],
  ] },
];
const CH = Object.fromEntries(CHAPTERS.map((c) => [c.k, c]));

// The finishes list — the four documents asked for every product (her order, 06.11.26).
const FIN_COLS = [["maint", "הוראות תחזוקה ואחזקה"], ["warranty", "כתב אחריות"], ["s755", "ת\"י 755"], ["service", "פרטי מחלקת בדק"]];

// Her text, word for word (28.10.26).
const MSG_921 = `שלום
לצורך השלמת תיק המתקן של הפרויקט, אבקש להעביר עבור כלל הציוד,
המוצרים והעבודות שסופקו ו/או בוצעו על ידכם את המסמכים והמידע הבאים:

* אישורי מכון התקנים ו/או תעודות בדיקה וסיווג בהתאם לת״י 755 ות״י 921, ככל שרלוונטי.
* הוראות תחזוקה ואחזקה שוטפת
* כתב אחריות
* פרטי מחלקת הבדק והשירות מטעמכם:
   * שם איש קשר
   * מספר נייד
   * מספר טלפון
   * כתובת מייל

במידה וסופקו מספר מוצרים או בוצעו מספר סוגי עבודות במסגרת הפרויקט,
אבקש להעביר את המסמכים עבור כל מוצר או עבודה בנפרד ובאופן ברור.
ככל שאחד מהמסמכים או התקנים אינו רלוונטי למוצר או לעבודה שסופקו על ידכם,
אבקש לציין זאת במפורש.

בברכה,`;
// Chapters 5 and 6: she will word these later. Until then a plain placeholder,
// editable from the screen ("עריכת נוסח") and saved with the project.
const MSG_DEFAULT = {
  designers: `שלום
לצורך השלמת תיק המתקן של הפרויקט, אבקש להעביר אישור חתום מטעמכם כי העבודות בתחום אחריותכם בוצעו בהתאם לתוכניות ולמפרט.

בברכה,`,
  contractors: `שלום
לצורך השלמת תיק המתקן של הפרויקט, אבקש להעביר הצהרה חתומה מטעמכם כי העבודות שבוצעו על ידכם בוצעו בהתאם לתוכניות, למפרט ולדרישות בטיחות האש.

בברכה,`,
};

const blank = () => ({ v: 2, items: {}, custom: {}, finishes: [], floors: null, asMade: {}, msgs: {} });
const uid = () => Math.random().toString(36).slice(2, 10);

// Floors for AS MADE: the project's own range when it is short enough to be a
// list of floors that will be handed over; otherwise she types them.
function floorsFromProject(project) {
  const a = parseInt(String(project?.floorsFrom ?? "").trim(), 10);
  const b = parseInt(String(project?.floorsTo ?? "").trim(), 10);
  if (Number.isFinite(a) && Number.isFinite(b) && b >= a && b - a < 12) return Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
  if (Number.isFinite(a) && !Number.isFinite(b)) return [String(a)];
  return [];
}

// ----------------------------------------------------------------------------- counting
function chapterItems(data, ch) {
  const fixed = (ch.items || []).map(([id, label]) => ({ id, label, custom: false }));
  const extra = ((data.custom || {})[ch.k] || []).map((x) => ({ id: x.id, label: x.label, custom: true }));
  return fixed.concat(extra);
}
// A cell of the finishes list: what she ticked, or — for the service
// department — V on its own when the supplier's library entry has the details.
function finCell(row, k, lib) {
  const v = (row.cells || {})[k] || "";
  if (v) return v;
  if (k === "service" && supLibHasService(supLibFind(lib, row.supplier))) return "auto";
  return "";
}
function finRowState(row, lib) {
  const cells = FIN_COLS.map(([k]) => finCell(row, k, lib));
  if (cells.every((c) => c === "na")) return "na";
  if (cells.every((c) => c === "v" || c === "auto" || c === "na")) return "done";
  return "open";
}
function progressOf(data, ch, floors, lib) {
  if (ch.kind === "contacts") return { label: "", done: 0, total: 0 };
  if (ch.kind === "service") {
    const sup = serviceSuppliers(data);
    return { done: sup.filter((n) => supLibHasService(supLibFind(lib, n))).length, total: sup.length };
  }
  if (ch.kind === "finishes") {
    const rows = (data.finishes || []).map((r) => finRowState(r, lib)).filter((s) => s !== "na");
    return { done: rows.filter((s) => s === "done").length, total: rows.length };
  }
  if (ch.kind === "asmade") {
    let done = 0, total = 0;
    (ch.items || []).forEach(([id]) => {
      const st = (data.asMade || {})[id] || {};
      if (st.na) return;
      floors.forEach((f) => { total++; if ((st.floors || {})[f]) done++; });
    });
    return { done, total };
  }
  const st = data.items || {};
  const rel = chapterItems(data, ch).filter((it) => !(st[it.id] || {}).na);
  return { done: rel.filter((it) => (st[it.id] || {}).done).length, total: rel.length };
}

// The suppliers of the service-department list: every supplier of the
// finishes list, then the ones she added by hand, less the ones she took off.
// 01.12.26 — the company a contact belongs to is the one picked for it in the
// contacts (its companyId, as the contacts card shows it). The company name
// written on the contact is only a fallback: picking another company changes
// the id and leaves that name behind, so reading the name first put people
// under a supplier that was no longer theirs.
function contactCoNames(c, catalog) {
  const co = c && c.companyId ? ((catalog && catalog.companies) || []).find((x) => x.id === c.companyId) : null;
  const src = co || (c && c.company) || {};
  return [src.he, src.en].map(coKey).filter(Boolean);
}
// "גומטכניקה" and "גומטכניקה בע״מ" are the same supplier.
function coKey(x) { return supLibNorm(x).replace(/[\s,.]*(בעמ|בע\.מ|ltd|ltd\.|inc)$/i, "").trim(); }
function serviceSuppliers(data) {
  const out = [], seen = new Set();
  const hidden = new Set((data.serviceHidden || []).map(supLibNorm));
  (data.finishes || []).map((r) => r.supplier).concat(data.serviceExtra || []).forEach((n) => {
    const name = String(n || "").trim(), k = supLibNorm(name);
    if (!name || seen.has(k) || hidden.has(k)) return;
    seen.add(k); out.push(name);
  });
  return out;
}

// ----------------------------------------------------------------------------- styles
const css = `
.fac{font-family:'Assistant','Inter',sans-serif;color:var(--ink,#17181c);font-size:14px;width:100%;box-sizing:border-box;max-width:1100px;margin:0 auto;padding:0 16px 28px}
.fac .facHead{display:flex;align-items:center;justify-content:center;gap:10px;margin:4px 0 12px;flex-wrap:wrap;text-align:center}
.fac .facHead h2{font-size:19px;font-weight:800;margin:0}
.fac .facHead .facSub{font-size:12.5px;color:var(--steel,#5b5e66);font-weight:600}
.fac .cardGrid{padding-inline:0}
.fac .dashCard{justify-content:center;min-height:84px;padding-bottom:20px}
/* 06.11.26 — the cubes carry their name and a progress line at the foot that
   turns green as the table is ticked; no counts. */
.fac .facProg{position:absolute;left:12px;right:12px;bottom:7px;height:4px;border-radius:99px;background:var(--line-soft,#eceef1);overflow:hidden}
.fac .facProg>i{display:block;height:100%;background:#43a06b}
.fac .facCount{font-size:10.5px;color:var(--mist,#9a9da5);font-weight:600;margin-top:2px}
.fac .dashCard.facAllDone{border-color:#9fd3ae;background:#f2faf4}
.fac .facBar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:var(--surface,#fff);border:1px solid var(--line,#e6e6e9);border-radius:12px;padding:8px 12px;margin-bottom:10px}
.fac .facFrame{background:var(--surface,#fff);border:1px solid var(--line,#e6e6e9);border-radius:14px;padding:14px 16px;width:100%;min-height:620px;box-sizing:border-box}
.fac .facFrame>.facBar:first-child{border:0;border-bottom:1px solid var(--line,#e6e6e9);border-radius:0;padding:0 0 10px;margin-bottom:12px}
.fac .facFrame .panel{box-shadow:none;border:0;padding:0;margin:0;width:100%;max-width:none;background:transparent}
.fac .facFrame .contactsAdminBar{margin-top:0}
.fac .facBack{display:inline-flex;align-items:center;gap:4px;border:0;background:transparent;color:#8a8d94;font:inherit;font-size:13px;font-weight:700;cursor:pointer;padding:2px 4px;margin:0 0 6px;border-radius:6px}
.fac .facBack:hover{color:#3f434b;background:#f2f3f6}
.fac .facBar .facTitle{font-weight:800;font-size:15px;margin-inline-end:auto;display:flex;align-items:center;gap:8px}
.fac .facBtn{display:inline-flex;align-items:center;gap:6px;font:inherit;font-size:13px;font-weight:600;padding:6px 12px;border-radius:9px;border:1px solid var(--line,#e6e6e9);background:#fff;color:var(--ink,#17181c);cursor:pointer}
.fac .facBtn:hover{border-color:var(--accent,#17181c)}
.fac .facBtn.primary{background:var(--accent,#17181c);border-color:var(--accent,#17181c);color:#fff}
.fac .facBtn.icon{padding:6px 8px}
.fac .facBtn:disabled{opacity:.45;cursor:default}
.fac .facWin{background:var(--surface,#fff);border:1px solid var(--line,#e6e6e9);border-radius:12px;overflow:auto}
.fac table{border-collapse:collapse;width:100%}
.fac th{background:#f4f6f9;font-weight:800;font-size:12.5px;padding:8px 10px;border-bottom:1px solid var(--line,#e6e6e9);white-space:nowrap;text-align:center}
.fac td{padding:7px 10px;border-bottom:1px solid var(--line,#e6e6e9);text-align:center;vertical-align:middle;font-size:13.5px}
.fac td.lbl{text-align:start;font-weight:600}
.fac td.num{color:var(--mist,#9a9da5);width:44px;font-variant-numeric:tabular-nums}
.fac tr.ok td{background:#e3f3e6}
.fac tr.na td{background:#f4f4f6;color:#a6a9b0}
.fac tr.na td.lbl{text-decoration:line-through;text-decoration-color:#c9ccd2}
.fac input[type=checkbox]{width:17px;height:17px;cursor:pointer;accent-color:#1f7a3e}
.fac tr.na input.doneBox{cursor:not-allowed}
.fac input.naBox{accent-color:#8a8d94}
.fac .facIn{width:100%;min-width:90px;border:1px solid var(--line,#e6e6e9);border-radius:7px;padding:5px 8px;font:inherit;font-size:13px;background:#fff}
.fac tr.na .facIn{background:transparent;color:inherit}
.fac .facFilesCell{min-width:150px}
.fac .facFiles{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:4px}
.fac .facFile{display:inline-flex;align-items:center;gap:2px;background:#eef3fb;border:1px solid #d5e0f2;border-radius:999px;padding:1px 4px 1px 8px;max-width:180px}
.fac .facFileName{border:0;background:transparent;font:inherit;font-size:12px;font-weight:700;color:#1A559E;cursor:pointer;display:inline-flex;align-items:center;gap:4px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:150px;padding:0}
.fac .facFileX{border:0;background:transparent;cursor:pointer;color:#8a8d94;display:inline-flex;padding:2px}
.fac .facFileX:hover{color:#b02a37}
.fac .facUp{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:7px;cursor:pointer;color:#1f2a44}
.fac .facUp:hover{background:#eceef2}.fac .facUp.busy{opacity:.4;pointer-events:none}
.facViewScrim{position:fixed;inset:0;background:rgba(15,18,25,.55);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px}
.facView{background:#fff;border-radius:14px;width:min(1000px,96vw);height:min(88vh,1100px);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.3);font-family:'Assistant','Inter',sans-serif}
.facViewBar{display:flex;align-items:center;gap:8px;padding:10px 14px;border-bottom:1px solid #e6e6e9}
.facViewName{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:14px}
.facViewBar a.facBtn{text-decoration:none;color:inherit}
.facViewBody{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;background:#f4f5f7}
.facViewBody iframe{width:100%;height:100%;border:0;background:#fff}
.facViewBody img{max-width:100%;max-height:100%;object-fit:contain}
.fac .tri{min-width:34px;height:28px;border-radius:7px;border:1px solid var(--line,#e6e6e9);background:#fff;font:inherit;font-weight:800;cursor:pointer;color:#1f7a3e}
.fac .tri.v{background:#cfeAd6;border-color:#9fd3ae}
.fac .tri.na{background:#eceef2;color:#8a8d94;font-size:11px;font-weight:700}
.fac td.cellV{background:#e3f3e6}
.fac td.cellNa{background:#f4f4f6}
.fac .facLegend{display:flex;gap:14px;justify-content:center;flex-wrap:wrap;font-size:12px;color:var(--steel,#5b5e66);margin:8px 0 0}
.fac .facLegend i{display:inline-block;width:12px;height:12px;border-radius:3px;vertical-align:-2px;margin-inline-end:5px;border:1px solid #d9dce2}
.fac .facSave{display:flex;justify-content:center;align-items:center;gap:10px;margin-top:14px}
.fac .facSaved{font-size:12.5px;color:#1f7a3e;font-weight:700}
.fac .facErr{color:#b02a37;font-weight:600;font-size:13px;text-align:center;margin:10px 0}
.fac .facMsg{background:#fff;border:1px solid var(--line,#e6e6e9);border-radius:12px;padding:10px 12px;margin-bottom:10px}
.fac .facMsg pre{white-space:pre-wrap;font:inherit;font-size:13px;margin:6px 0 0;line-height:1.55}
.fac .facMsg textarea{width:100%;min-height:200px;font:inherit;font-size:13px;border:1px solid var(--line,#e6e6e9);border-radius:8px;padding:8px;line-height:1.55}
.fac .facScrim{position:fixed;inset:0;background:rgba(16,17,20,.32);z-index:880;display:flex;align-items:center;justify-content:center;padding:16px}
.fac .facMailWin{background:#fff;border-radius:14px;box-shadow:0 18px 48px rgba(0,0,0,.22);width:min(560px,100%);max-height:86vh;overflow:auto;padding:14px 16px;position:relative}
.fac .facMailWin h3{margin:0 0 12px;text-align:center;font-size:16px;font-weight:800}
.fac .facMailWin .x{position:absolute;top:10px;inset-inline-end:10px;border:0;background:none;cursor:pointer;color:#8a8d94;display:flex}
.fac .facMailOpts{display:flex;flex-direction:column;gap:8px;max-width:300px;margin:0 auto}
.fac .facMailOpts .facBtn{justify-content:flex-start;padding:9px 14px;font-size:14px}
.fac .facMailOpts .facBtn.on{border-color:var(--accent,#17181c);background:#f4f6f9}
.fac .facMailWin pre{white-space:pre-wrap;font:inherit;font-size:13px;line-height:1.55;background:#fafbfc;border:1px solid var(--line,#e6e6e9);border-radius:10px;padding:10px;margin:12px 0 0}
.fac .facMailWin textarea{width:100%;min-height:240px;font:inherit;font-size:13px;border:1px solid var(--line,#e6e6e9);border-radius:10px;padding:10px;line-height:1.55;margin-top:12px;box-sizing:border-box}
.fac table.svcTbl{table-layout:fixed}
.fac table.svcTbl th{white-space:normal;line-height:1.2;padding:7px 5px;font-size:12px}
.fac table.svcTbl td{padding:8px 6px;vertical-align:middle;text-align:center}
.fac table.svcTbl .facIn{min-width:0;padding:4px 6px;font-size:12.5px;text-align:center}
.fac table.svcTbl .facIn::placeholder{text-align:center}
/* 06.11.26 — the service department in greys, apart from the rest. */
.fac table.svcTbl th.grp{background:#e4e6ea;color:#3f434b}
.fac table.svcTbl td.svcCell{background:#f6f7f9}
.fac .svcName2{margin-bottom:5px}
.fac .svcLine{display:grid;grid-template-columns:54px 1fr;align-items:center;gap:6px;margin-top:4px}
.fac .svcLine span{font-size:11.5px;font-weight:700;color:#5b5e66;text-align:start}
.fac td.svcNoteCell{padding:8px 6px}
.fac textarea.svcNote{display:block;width:100%;min-height:118px;resize:vertical;box-sizing:border-box;text-align:start}
.fac .svcLogo{width:64px;height:44px;border-radius:7px;border:1px dashed #cfd3da;background:#fafbfc;display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer;color:#a6a9b0;position:relative;margin:0 auto}
.fac .svcLogo img{max-width:100%;max-height:100%;object-fit:contain}
.fac .svcLogo:hover{border-color:#8a8d94}
.fac .svcLogo:hover .finPicX{display:flex}
.fac .svcName{font-weight:800;font-size:13.5px;text-align:center}
.fac .svcLib{font-size:11px;font-weight:700;color:#15803D;margin-top:3px;text-align:center}
.fac .svcLib.new{color:#b26b00}
.fac .svcPpl{font-size:12px;text-align:center;line-height:1.45}
.fac .svcPpl .p{padding:2px 0;border-bottom:1px solid #f0f0f2}
.fac .svcPpl .p:last-child{border-bottom:0}
.fac .svcPpl b{font-size:12.5px}
.fac .svcPpl a{color:inherit;text-decoration:none}
.fac .svcWar{font-size:12.5px;text-align:center}
.fac .svcWar .ok{display:inline-flex;align-items:center;gap:4px;color:#1f7a3e;font-weight:800;margin-bottom:3px}
.fac .svcWar div.m{direction:ltr;text-align:center;font-weight:700;line-height:1.5}
.fac td.svcWarOn{background:#e3f3e6}
.fac .facSvc td{background:#fafbfc;padding:10px}
.fac .facSvcGrid{display:grid;grid-template-columns:repeat(4,minmax(120px,1fr));gap:8px;align-items:end;max-width:820px;margin:0 auto}
.fac .facSvcGrid label{display:flex;flex-direction:column;gap:3px;font-size:11.5px;font-weight:700;color:var(--steel,#5b5e66);text-align:start}
.fac .facFloors{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.fac .chip{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:99px;background:#eef1f5;font-weight:700;font-size:12.5px}
.fac .chip button{border:0;background:none;cursor:pointer;padding:0;color:#8a8d94;display:flex}
.fac .facEmpty{padding:22px;text-align:center;color:var(--mist,#9a9da5)}
.fac .facToast{position:fixed;bottom:22px;left:50%;transform:translateX(-50%);background:#101114;color:#fff;padding:9px 16px;border-radius:10px;font-weight:600;font-size:13px;z-index:900}
.fac .facPick{background:#fff;border:1px solid var(--line,#e6e6e9);border-radius:12px;padding:10px 12px;margin-bottom:10px}
.fac .facPickBar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}
.fac .facPickSearch{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line,#e6e6e9);border-radius:8px;padding:4px 8px}
.fac .facPickSearch input{border:0;outline:0;font:inherit;font-size:13px;min-width:160px}
.fac .facPickAll{display:inline-flex;align-items:center;gap:6px;font-weight:700;font-size:13px;cursor:pointer;margin-inline-start:auto}
.fac .facPickList{max-height:340px;overflow:auto;border:1px solid var(--line,#e6e6e9);border-radius:10px}
.fac .facPickRow{display:grid;grid-template-columns:22px 130px 90px 1fr 150px 52px;gap:8px;align-items:center;padding:6px 10px;border-bottom:1px solid #f0f0f2;cursor:pointer;font-size:13px}
.fac .facPickRow:hover{background:#f5f7fb}
.fac .facPickRow .pic,.fac .finPic{width:46px;height:38px;border-radius:6px;border:1px solid #e3e5ea;background:#f6f7f9;display:flex;align-items:center;justify-content:center;overflow:hidden;margin:0 auto}
.fac .facPickRow .pic img,.fac .finPic img{width:100%;height:100%;object-fit:contain;background:#fff}
.fac .finPic{cursor:pointer;color:#a6a9b0;position:relative}
.fac .finPic:hover{border-color:#8a8d94}
.fac .finPicX{position:absolute;top:-1px;inset-inline-end:-1px;border:0;background:#fff;border-radius:0 6px 0 6px;padding:1px;cursor:pointer;display:none;color:#b02a37}
.fac .finPic:hover .finPicX{display:flex}
.fac td.finNote{min-width:150px}
.fac table.finTbl th{white-space:normal;line-height:1.2;padding:7px 5px;font-size:12px}
.fac table.finTbl td{padding:5px 4px}
.fac table.finTbl .facIn{min-width:0;padding:5px 6px}
.fac table.finTbl td.lbl{min-width:170px}
/* 08.11.26 — the finishes table: what came from LLI as text (two lines a row),
   round ticks, narrow tick columns, the heading fixed while the rows scroll. */
.fac .finSearch{display:flex;align-items:center;gap:6px;border:1px solid var(--line,#e6e6e9);border-radius:9px;padding:5px 10px;margin:0 0 8px;max-width:360px;background:#fff}
.fac .finSearch input{border:0;outline:0;font:inherit;font-size:13px;flex:1;min-width:0;background:transparent}
.fac .finSearch button{border:0;background:none;cursor:pointer;color:#8a8d94;display:flex;padding:0}
.fac .facWin.finWin{max-height:calc(100vh - 210px);overflow:auto}
.fac table.finTbl{table-layout:auto}
.fac table.finTbl thead th{position:sticky;top:0;z-index:3;background:#f4f6f9;box-shadow:0 1px 0 var(--line,#e6e6e9)}
.fac table.finTbl td{height:58px;padding:5px 6px}
.fac table.finTbl th.fK,.fac table.finTbl td.fK{width:62px;padding-inline:2px}
.fac table.finTbl th.fK{font-size:11px}
.fac table.finTbl td.fC{width:96px}
.fac table.finTbl td.fM{width:1%;white-space:nowrap}
.fac table.finTbl td.fS{width:120px}
.fac table.finTbl td.fP{width:56px}
.fac table.finTbl td.fA{width:1%}
.fac table.finTbl td.fD{min-width:260px}
.fac .finTx{font-size:13px;line-height:1.35;white-space:pre-wrap;word-break:break-word}
.fac .finTx.m{font-weight:800;white-space:nowrap}
.fac .finTx.d{text-align:start;font-weight:600}
.fac .finGone{display:inline-block;margin-top:3px;font-size:11px;font-weight:700;color:#b26b00;background:#fdf1dc;border-radius:99px;padding:1px 8px}
.fac .finPic.ro{cursor:default}
.fac .finPic.ro:hover{border-color:#e3e5ea}
.fac table.finTbl .tri{min-width:0;width:30px;height:30px;border-radius:50%;padding:0;display:inline-flex;align-items:center;justify-content:center}
.fac table.finTbl .tri.na{color:#8a8d94;background:#e9ebef;border-color:#d3d6dc}
.fac table.finTbl td.fK{background:transparent}
.fac table.finTbl tr.ok td,.fac table.finTbl tr.na td{background:transparent}
.fac table.finTbl th,.fac table.finTbl td{border-inline-start:1px solid #eceef1}
.fac table.finTbl th:first-child,.fac table.finTbl td:first-child{border-inline-start:0}
.fac .finK{display:flex;align-items:center;justify-content:center;gap:3px}
.fac .finEye{border:0;background:none;cursor:pointer;color:#c3c6cc;display:flex;padding:2px}
.fac .finEye.on{color:#1d3f7a}
.fac .svcWin{width:min(620px,100%)}
.fac .svcHead{display:flex;align-items:center;gap:8px;justify-content:center;position:relative;margin-bottom:12px;font-size:15px}
.fac .svcX{border:0;background:none;cursor:pointer;color:#5b5e66;display:flex;padding:2px;position:absolute;right:0;top:50%;transform:translateY(-50%)}
.fac .svcRead{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 18px;max-width:480px;margin:0 auto}
.fac .svcRead>div{display:flex;flex-direction:column;gap:2px;text-align:center}
.fac .svcRead span{font-size:11.5px;font-weight:700;color:#5b5e66}
.fac .svcRead b,.fac .svcRead a{font-size:14px;color:inherit;text-decoration:none;font-weight:700}
.fac .facPickRow .d{font-weight:600}.fac .facPickRow .c,.fac .facPickRow .s{color:#5b5e66;font-size:12.5px}
@media (max-width:700px){.fac .facSvcGrid{grid-template-columns:1fr 1fr}.fac .facPickRow{grid-template-columns:22px 1fr 52px}.fac .facPickRow .c,.fac .facPickRow .m,.fac .facPickRow .s{display:none}}
`;

// ----------------------------------------------------------------------------- mail / copy
function openMail({ to, bcc, subject, body }) {
  const q = [];
  if (bcc) q.push("bcc=" + encodeURIComponent(bcc));
  if (subject) q.push("subject=" + encodeURIComponent(subject));
  if (body) q.push("body=" + encodeURIComponent(body.replace(/\n/g, "\r\n")));
  window.location.href = `mailto:${encodeURIComponent(to || "").replace(/%40/g, "@").replace(/%2C/g, ",")}?${q.join("&")}`;
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {
    try {
      const ta = document.createElement("textarea"); ta.value = t; document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); ta.remove(); return true;
    } catch (e2) { return false; }
  }
}

// ----------------------------------------------------------------------------- the module
export function FacilityFile({ projectId, project, projectName, contactsNode, contactsExportNode, printParts, currentEmail, lliItems, contacts, catalog, onAddContacts, boardExport }) {
  const print = useMemo(() => makeFacilityPrint({ projectName, ...(printParts || {}) }), [projectName, printParts]);
  const [data, setData] = useState(null);
  const [loadedFor, setLoadedFor] = useState(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(null);              // chapter key
  const [saveState, setSaveState] = useState("");      // "", "saving", "saved"
  const [toast, setToast] = useState("");
  const dirtyRef = useRef(false);
  const runRef = useRef(0);
  const timerRef = useRef(null);
  const dataRef = useRef(null);
  dataRef.current = data;
  const openRef = useRef(null);
  openRef.current = open;
  // The suppliers' library (shared by every project): the service departments.
  const [lib, setLib] = useState([]);
  const reloadLib = async (force) => { try { setLib((await supLibLoad(force)).slice()); } catch (e) { console.warn("[facility] supplier library", e); } };
  useEffect(() => { reloadLib(false); }, []);

  // ---------------------------------------------------------------- load
  useEffect(() => {
    let off = false;
    setData(null); setLoadedFor(null); setErr(""); dirtyRef.current = false;
    (async () => {
      const { data: row, error } = await supabase.from("facility_files").select("data").eq("project_id", projectId).maybeSingle();
      if (off) return;
      if (error) {
        console.warn("[facility] load failed", error);
        setErr(/relation|does not exist|schema cache/i.test(error.message || "")
          ? "טבלת תיק המתקן עדיין לא קיימת ב-Supabase — יש להריץ את facility/supabase/001_facility.sql"
          : "טעינת תיק המתקן נכשלה: " + (error.message || ""));
        return;
      }
      const d = { ...blank(), ...((row && row.data) || {}) };
      if (!Array.isArray(d.floors)) d.floors = floorsFromProject(project);
      if (!Array.isArray(d.finishes)) d.finishes = [];
      console.info("[facility] loaded", projectId, row ? "existing" : "new", { finishes: d.finishes.length });
      setData(d); setLoadedFor(projectId);
    })();
    return () => { off = true; };
  }, [projectId]);

  // ---------------------------------------------------------------- save
  const saveNow = async () => {
    clearTimeout(timerRef.current);
    if (!dirtyRef.current || loadedFor !== projectId || !dataRef.current) return;
    const run = ++runRef.current;
    const payload = dataRef.current;
    dirtyRef.current = false;
    setSaveState("saving");
    const { error } = await supabase.from("facility_files").upsert(
      { project_id: projectId, data: payload, updated_at: new Date().toISOString(), updated_by: currentEmail || null },
      { onConflict: "project_id" });
    if (run !== runRef.current) return;                // overtaken by a newer save: that one decides
    if (error) {
      console.warn("[facility] save failed", error);
      dirtyRef.current = true;
      setSaveState(""); setErr("השמירה נכשלה: " + (error.message || ""));
      return;
    }
    console.info("[facility] saved", projectId);
    setErr(""); setSaveState("saved");
    setTimeout(() => setSaveState((s) => (s === "saved" ? "" : s)), 2200);
  };
  const saveRef = useRef(saveNow);
  saveRef.current = saveNow;
  // leaving the cube with an edit in hand: save it — only an edit made on purpose, for this project
  useEffect(() => () => { if (dirtyRef.current) saveRef.current(); }, []);

  const edit = (fn) => {
    setData((cur) => {
      if (!cur) return cur;
      const next = fn(structuredClone(cur));
      dirtyRef.current = true;
      dataRef.current = next;
      return next;
    });
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => saveRef.current(), 900);
  };

  // ---------------------------------------------------------------- Back button
  useEffect(() => {
    const onPop = () => { if (openRef.current) setOpen(null); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const goChapter = (k) => { try { window.history.pushState({ awfac: Date.now() }, ""); } catch (e) {} setOpen(k); };
  const goBack = () => { try { window.history.back(); } catch (e) { setOpen(null); } };

  const flash = (t) => { setToast(t); setTimeout(() => setToast(""), 1800); };
  const floors = (data && data.floors) || [];

  if (err && !data) return html`<div className="fac" dir="rtl"><style>${css}</style><p className="facErr">${err}</p></div>`;
  if (!data) return html`<div className="fac" dir="rtl"><style>${css}</style><p className="facEmpty">טוען…</p></div>`;

  const ch = open ? CH[open] : null;
  const saveRow = html`<div className="facSave">
    <button type="button" className="facBtn primary" onClick=${() => { dirtyRef.current = true; saveNow(); }}>
      <${Save} size=${15} strokeWidth=${2.2} /> שמירה</button>
    ${saveState === "saving" && html`<span className="facSaved" style=${{ color: "#5b5e66" }}>שומר…</span>`}
    ${saveState === "saved" && html`<span className="facSaved">נשמר ✓</span>`}
  </div>`;

  // ---------------------------------------------------------------- the nine buttons
  if (!ch) {
    const tail = CHAPTERS.length % 3;
    return html`<div className="fac" dir="rtl"><style>${css}</style>
      ${err && html`<p className="facErr">${err}</p>`}
      <div className=${`cardGrid ${tail === 1 ? "tail1" : tail === 2 ? "tail2" : ""}`.trim()}>
        ${CHAPTERS.map((c) => {
          const p = progressOf(data, c, floors, lib);
          const all = p.total > 0 && p.done === p.total;
          return html`<button key=${c.k} type="button" className=${`dashCard ${all ? "facAllDone" : ""}`} onClick=${() => goChapter(c.k)}>
            <div className="cardIcon" style=${{ color: c.color }}><${c.icon} size=${20} strokeWidth=${1.7} /></div>
            <div style=${{ width: "100%" }}>
              <p className="cardTitle">${c.he}</p>
              ${c.kind !== "contacts" && html`<${F}><div className="facProg"><i style=${{ width: `${p.total ? Math.round((p.done / p.total) * 100) : 0}%` }} /></div>
<//>`}
            </div>
          </button>`;
        })}
      </div>
    </div>`;
  }

  // 06.11.26 — the way back is a small grey arrow at the top, on the right;
  // the bar keeps the chapter's own tools.
  const bar = (extra) => html`<div className="facBar">
      <span className="facTitle"><${ch.icon} size=${18} strokeWidth=${1.9} color=${ch.color} /> ${ch.he}</span>
      ${extra}
    </div>`;

  let body = null;
  if (ch.kind === "contacts") body = html`<${F}>${bar(contactsExportNode || null)}${contactsNode}<//>`;
  else if (ch.kind === "check") body = html`<${F}><${CheckChapter} ch=${ch} data=${data} edit=${edit} bar=${bar} projectName=${projectName} flash=${flash} boardExport=${boardExport} projectId=${projectId} />${saveRow}<//>`;
  else if (ch.kind === "service") body = html`<${F}><${ServiceChapter} data=${data} edit=${edit} bar=${bar} print=${print} flash=${flash} projectName=${projectName} boardExport=${boardExport}
    contacts=${contacts || []} catalog=${catalog || {}} lib=${lib} reloadLib=${reloadLib} projectId=${projectId} />${saveRow}<//>`;
  else if (ch.kind === "finishes") body = html`<${F}><${FinishesChapter} data=${data} edit=${edit} bar=${bar} projectName=${projectName} print=${print} flash=${flash}
    lliItems=${lliItems || []} contacts=${contacts || []} catalog=${catalog || {}} onAddContacts=${onAddContacts} lib=${lib} reloadLib=${reloadLib}
    projectId=${projectId} boardExport=${boardExport} />${saveRow}<//>`;
  else if (ch.kind === "asmade") body = html`<${F}><${AsMadeChapter} ch=${ch} data=${data} edit=${edit} bar=${bar} floors=${floors} projectName=${projectName} flash=${flash} boardExport=${boardExport} />${saveRow}<//>`;

  // 06.11.26 — every chapter sits in the same white frame, the size of the
  // contacts chapter's, whichever folder is open.
  return html`<div className="fac" dir="rtl"><style>${css}</style>
    ${err && html`<p className="facErr">${err}</p>`}
    <button type="button" className="facBack" onClick=${goBack} title="חזרה לתיק מתקן"><${ArrowRight} size=${15} strokeWidth=${2.2} /> חזרה</button>
    <div className="facFrame">${body}</div>
    ${toast && html`<div className="facToast">${toast}</div>`}
  </div>`;
}

// ----------------------------------------------------------------------------- PDF / Excel of a list
// 01.12.26 — every folder of the facility file prints its list to PDF and to
// Excel the way the site's lists do: the report-details window first (title,
// subtitle, date, colours), then the boards' own design. `build` gives the
// table at the moment of printing: { head, body, widths, tone }.
function fmtD(boardExport, iso) {
  if (!iso) return "";
  if (boardExport && boardExport.fmtDate) return boardExport.fmtDate(iso);
  const [y, m, d] = String(iso).split("-");
  return d ? `${d}.${m}.${y}` : String(iso);
}
function ListExport({ boardExport, projectName, report, sheetName, disabled, build, flash, portrait }) {
  const [ask, setAsk] = useState(null);
  if (!boardExport) return null;
  const titles = () => ({
    title: (projectName || "").trim() || report,
    subtitle: report,
    date: `תאריך הנפקת דוח ${fmtD(boardExport, new Date().toISOString().slice(0, 10))}`
  });
  const run = async (kind, hdr) => {
    const H = hdr || titles();
    const g = build();
    if (!g || !g.body.length) return;
    const toneRows = H.tones === false ? null : g.tone;
    const port = typeof portrait === "function" ? portrait() : portrait !== false;
    try {
      if (kind === "pdf") {
        boardExport.pdf({ title: H.title, subtitle: H.subtitle, issuedLabel: H.date, fileName: boardExport.fileName(report, ""),
          head: g.head, body: g.body, widths: g.widths, toneRows, noStamp: true, portrait: port });
      } else {
        const res = await boardExport.xlsx({ title: H.title, subtitle: [H.subtitle, H.date].filter((x) => String(x || "").trim()).join(" · "),
          sheetName: (sheetName || report).slice(0, 31), fileName: boardExport.fileName(report, "xlsx"),
          head: g.head, body: g.body, widths: g.widths, colTypes: g.head.map(() => "text"), toneRows });
        if (res && res.styled === false && flash) flash("הקובץ נשמר ללא עיצוב");
      }
    } catch (e) { console.warn("[facility] export failed", e); if (flash) flash("ההפקה נכשלה"); }
  };
  return html`<${F}>
    <button type="button" className="facBtn" disabled=${disabled} title=${`הדפסת ${report} ל-PDF`} onClick=${() => setAsk("pdf")}><${FileText} size=${15} /> PDF</button>
    <button type="button" className="facBtn" disabled=${disabled} title=${`${report} לאקסל`} onClick=${() => setAsk("xlsx")}><${FileSpreadsheet} size=${15} /> Excel</button>
    ${ask && html`<${PrintLangAsk} startLang="he" titles=${titles}
      onPick=${(lg, who, hdr) => { const k = ask; setAsk(null); run(k, hdr); }} onClose=${() => setAsk(null)} />`}<//>`;
}

// ----------------------------------------------------------------------------- the approvals' own files
// 01.12.26 — the standards institute's approvals themselves (one test can
// have several): uploaded on the row, opened inside the site, and downloaded
// from the window that opens.
const FAC_BUCKET = "submittals";
async function facUpload(projectId, itemId, file) {
  const safe = String(file.name || "file").replace(/[^\w.\-]+/g, "_").slice(-80);
  const path = `${projectId}/facility/${itemId}/${Date.now().toString(36)}-${safe}`;
  const { error } = await supabase.storage.from(FAC_BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
  if (error) throw error;
  return { id: `f-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: file.name || safe, path, size: file.size || 0, type: file.type || "", at: new Date().toISOString().slice(0, 10) };
}
function FacFileView({ file, onClose }) {
  const [url, setUrl] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let off = false;
    supabase.storage.from(FAC_BUCKET).createSignedUrl(file.path, 3600)
      .then(({ data, error }) => { if (off) return; if (error) setErr(error.message || "שגיאה"); else setUrl(data && data.signedUrl); });
    return () => { off = true; };
  }, [file.path]);
  const isImg = /^image\//.test(file.type || "") || /\.(png|jpe?g|gif|webp)$/i.test(file.name || "");
  const isPdf = /pdf/i.test(file.type || "") || /\.pdf$/i.test(file.name || "");
  const download = async () => {
    try {
      const { data, error } = await supabase.storage.from(FAC_BUCKET).download(file.path);
      if (error) throw error;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(data); a.download = file.name || "file";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { alert("ההורדה נכשלה: " + ((e && e.message) || "")); }
  };
  return html`<div className="facViewScrim" onClick=${onClose}>
    <div className="facView" dir="rtl" onClick=${(e) => e.stopPropagation()}>
      <div className="facViewBar">
        <b className="facViewName" title=${file.name}>${file.name}</b>
        <button type="button" className="facBtn primary" disabled=${!url} onClick=${download}><${Download} size=${15} /> הורדה</button>
        ${url && html`<a className="facBtn" href=${url} target="_blank" rel="noopener" title="פתיחה בלשונית חדשה"><${ExternalLink} size=${15} /></a>`}
        <button type="button" className="facBtn icon" title="סגירה" onClick=${onClose}><${X} size=${16} /></button>
      </div>
      <div className="facViewBody">
        ${err ? html`<p className="facErr">לא הצלחתי לפתוח את הקובץ: ${err}</p>`
          : !url ? html`<p className="facEmpty">טוען…</p>`
          : isImg ? html`<img src=${url} alt="" />`
          : isPdf ? html`<iframe src=${url} title=${file.name}></iframe>`
          : html`<p className="facEmpty">אין תצוגה לקובץ מסוג זה — אפשר להוריד אותו.</p>`}
      </div>
    </div>
  </div>`;
}

// ----------------------------------------------------------------------------- shared: the message box
function MessageBox({ text, onSave, subject, bcc, flash, editable }) {
  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  useEffect(() => { if (!editing) setDraft(text); }, [text, editing]);
  return html`<div className="facMsg">
    <div style=${{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <button type="button" className="facBtn" onClick=${() => setShow((s) => !s)}>
        ${show ? html`<${ChevronUp} size=${15} />` : html`<${ChevronDown} size=${15} />`} נוסח ההודעה</button>
      <button type="button" className="facBtn" onClick=${async () => flash((await copyText(text)) ? "ההודעה הועתקה" : "ההעתקה נכשלה")}>
        <${Copy} size=${15} /> העתקה</button>
      <button type="button" className="facBtn" onClick=${() => openMail({ bcc, subject, body: text })}>
        <${Mail} size=${15} /> פתיחת מייל</button>
      ${editable && show && !editing && html`<button type="button" className="facBtn" onClick=${() => setEditing(true)}><${Pencil} size=${14} /> עריכת נוסח</button>`}
    </div>
    ${show && !editing && html`<pre dir="rtl">${text}</pre>`}
    ${show && editing && html`<div style=${{ marginTop: 8 }}>
      <textarea dir="rtl" value=${draft} onChange=${(e) => setDraft(e.target.value)} />
      <div style=${{ display: "flex", gap: 8, marginTop: 6 }}>
        <button type="button" className="facBtn primary" onClick=${() => { onSave(draft); setEditing(false); }}>שמירת נוסח</button>
        <button type="button" className="facBtn" onClick=${() => { setDraft(text); setEditing(false); }}>ביטול</button>
      </div></div>`}
  </div>`;
}

// 06.11.26 — the envelope of the finishes list: one window, "נוסח ההודעה",
// four choices one under the other — view, edit, copy, send.
function MailMenu({ text, onSave, subject, bcc, flash, onClose }) {
  const [mode, setMode] = useState("");          // "", "view", "edit"
  const [draft, setDraft] = useState(text);
  return html`<div className="facScrim" onClick=${onClose}>
    <div className="facMailWin" dir="rtl" onClick=${(e) => e.stopPropagation()}>
      <button type="button" className="x" title="סגירה" onClick=${onClose}><${X} size=${17} /></button>
      <h3>נוסח ההודעה</h3>
      <div className="facMailOpts">
        <button type="button" className=${`facBtn ${mode === "view" ? "on" : ""}`} onClick=${() => setMode(mode === "view" ? "" : "view")}><${FileText} size=${16} /> 1. צפייה</button>
        <button type="button" className=${`facBtn ${mode === "edit" ? "on" : ""}`} onClick=${() => { setDraft(text); setMode(mode === "edit" ? "" : "edit"); }}><${Pencil} size=${15} /> 2. עריכה</button>
        <button type="button" className="facBtn" onClick=${async () => flash((await copyText(text)) ? "ההודעה הועתקה" : "ההעתקה נכשלה")}><${Copy} size=${15} /> 3. העתקה</button>
        <button type="button" className="facBtn" title=${bcc ? "מייל לכל הספקים שעוד חסר אצלם (בעותק מוסתר)" : "פתיחת מייל עם הנוסח"}
          onClick=${() => openMail({ bcc, subject, body: text })}><${Mail} size=${15} /> 4. שליחה</button>
      </div>
      ${mode === "view" && html`<pre>${text}</pre>`}
      ${mode === "edit" && html`<div>
        <textarea value=${draft} onChange=${(e) => setDraft(e.target.value)} />
        <div style=${{ display: "flex", gap: 8, marginTop: 8, justifyContent: "center" }}>
          <button type="button" className="facBtn primary" onClick=${() => { onSave(draft); setMode("view"); flash("הנוסח נשמר"); }}>שמירת נוסח</button>
          <button type="button" className="facBtn" onClick=${() => { setDraft(text); setMode(""); }}>ביטול</button>
          <button type="button" className="facBtn" title="חזרה לנוסח המקורי" onClick=${() => setDraft(MSG_921)}>נוסח מקורי</button>
        </div></div>`}
    </div></div>`;
}

// ----------------------------------------------------------------------------- chapters 2, 4–8: checklist
function CheckChapter({ ch, data, edit, bar, projectName, flash, boardExport, projectId }) {
  const [viewing, setViewing] = useState(null);
  const [upFor, setUpFor] = useState(null);
  const uploadFiles = async (id, files) => {
    setUpFor(id);
    try {
      const added = [];
      for (const f of files) added.push(await facUpload(projectId, id, f));
      edit((d) => { d.items = d.items || {}; const cur = d.items[id] || {}; d.items[id] = { ...cur, files: (cur.files || []).concat(added) }; return d; });
      flash(added.length > 1 ? `${added.length} קבצים הועלו` : "הקובץ הועלה");
    } catch (e) { console.warn("[facility] upload failed", e); flash("ההעלאה נכשלה"); }
    finally { setUpFor(null); }
  };
  const removeFile = (id, f) => {
    if (!confirm(`למחוק את ${f.name}?`)) return;
    edit((d) => { const cur = (d.items || {})[id] || {}; d.items[id] = { ...cur, files: (cur.files || []).filter((x) => x.id !== f.id) }; return d; });
    supabase.storage.from(FAC_BUCKET).remove([f.path]).catch(() => {});
  };
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState("");
  const items = chapterItems(data, ch);
  const st = data.items || {};
  const set = (id, patch) => edit((d) => {
    d.items = d.items || {};
    const cur = d.items[id] || {};
    const next = { ...cur, ...patch };
    if (patch.na) next.done = false;               // not relevant: no tick
    d.items[id] = next;
    return d;
  });
  const add = () => {
    const l = label.trim();
    if (!l) return;
    edit((d) => { d.custom = d.custom || {}; d.custom[ch.k] = [...(d.custom[ch.k] || []), { id: `${ch.k}-${uid()}`, label: l }]; return d; });
    setLabel(""); setAdding(false);
  };
  const remove = (id) => {
    if (!confirm("להסיר את השורה?")) return;
    edit((d) => { d.custom[ch.k] = (d.custom[ch.k] || []).filter((x) => x.id !== id); if (d.items) delete d.items[id]; return d; });
  };
  const pending = items.filter((it) => !(st[it.id] || {}).na && !(st[it.id] || {}).done);
  const msg = ch.mail ? ((data.msgs || {})[ch.k] ?? MSG_DEFAULT[ch.k] ?? "") : null;
  const subject = `${projectName || ""} – תיק מתקן – ${ch.he}`.replace(/^ – /, "");

  return html`<${F}>
    ${bar(html`${ch.add && html`<button type="button" className="facBtn" onClick=${() => setAdding((a) => !a)}><${Plus} size=${15} strokeWidth=${2.4} /> ${ch.add}</button>`}
      <${ListExport} boardExport=${boardExport} projectName=${projectName} report=${`${ch.he} – תיק מתקן`} sheetName=${ch.he} flash=${flash}
        disabled=${!items.length} build=${() => {
          const head = ["סעיף"].concat(ch.due ? ["מועד ביצוע לו\"ז פרויקט"] : []).concat(ch.files ? ["אישורים"] : []).concat(["בוצע", "לא רלוונטי", "הערה"]);
          const widths = ch.due && ch.files ? [32, 13, 9, 8, 10, 28] : ch.due ? [38, 14, 9, 11, 28] : [44, 10, 12, 34];
          const body = [], tone = [];
          items.forEach((it) => {
            const s = st[it.id] || {};
            body.push([it.label].concat(ch.due ? [fmtD(boardExport, s.due)] : []).concat(ch.files ? [(s.files || []).length ? `${(s.files || []).length} קבצים` : ""] : []).concat([s.done && !s.na ? "V" : "", s.na ? "V" : "", s.note || ""]));
            tone.push(s.na ? "na" : s.done ? "ok" : "");
          });
          return { head, body, widths, tone };
        }} />`)}
    ${ch.mail && html`<${MessageBox} text=${msg} editable=${true} subject=${subject} flash=${flash}
      onSave=${(t) => edit((d) => { d.msgs = d.msgs || {}; d.msgs[ch.k] = t; return d; })} />`}
    ${adding && html`<div className="facBar">
      <input className="facIn" style=${{ maxWidth: 420 }} autoFocus placeholder="שם הסעיף" value=${label}
        onChange=${(e) => setLabel(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") setAdding(false); }} />
      <button type="button" className="facBtn primary" onClick=${add}>הוספה</button>
      <button type="button" className="facBtn" onClick=${() => setAdding(false)}>ביטול</button>
    </div>`}
    <div className="facWin"><table>
      <thead><tr><th style=${{ textAlign: "start" }}>סעיף</th>
        ${ch.due && html`<th style=${{ lineHeight: 1.25 }}>מועד ביצוע<br />לו"ז פרויקט</th>`}
        ${ch.files && html`<th>אישורים</th>`}
        <th>בוצע V</th><th>לא רלוונטי</th><th>הערה</th><th></th></tr></thead>
      <tbody>${items.map((it, i) => {
        const s = st[it.id] || {};
        const cls = s.na ? "na" : s.done ? "ok" : "";
        return html`<tr key=${it.id} className=${cls}>
          <td className="lbl">${it.label}</td>
          ${ch.due && html`<td style=${{ width: 150 }}><input type="date" className="facIn" style=${{ minWidth: 0, width: 140 }} value=${s.due || ""}
            disabled=${!!s.na} onChange=${(e) => set(it.id, { due: e.target.value })} /></td>`}
          ${ch.files && html`<td className="facFilesCell"><div className="facFiles">
            ${(s.files || []).map((f) => html`<span key=${f.id} className="facFile">
              <button type="button" className="facFileName" title=${`${f.name} — צפייה`} onClick=${() => setViewing(f)}><${FileText} size=${13} /> ${f.name}</button>
              <button type="button" className="facFileX" title="מחיקת הקובץ" onClick=${() => removeFile(it.id, f)}><${X} size=${11} /></button></span>`)}
            <label className=${`facUp ${upFor === it.id ? "busy" : ""}`} title=${upFor === it.id ? "מעלה…" : "העלאת אישורים (אפשר כמה קבצים)"}>
              <${Paperclip} size=${15} />
              <input type="file" multiple accept="application/pdf,image/*" style=${{ display: "none" }}
                onChange=${(e) => { const fs = Array.from(e.target.files || []); e.target.value = ""; if (fs.length) uploadFiles(it.id, fs); }} /></label>
          </div></td>`}
          <td><input type="checkbox" className="doneBox" checked=${!!s.done} disabled=${!!s.na} onChange=${(e) => set(it.id, { done: e.target.checked })} /></td>
          <td><input type="checkbox" className="naBox" checked=${!!s.na} onChange=${(e) => set(it.id, { na: e.target.checked })} /></td>
          <td style=${{ minWidth: 180 }}><input className="facIn" value=${s.note || ""} placeholder=${s.na ? "סיבה" : ""} onChange=${(e) => set(it.id, { note: e.target.value })} /></td>
          <td style=${{ width: 40 }}>${it.custom && html`<button type="button" className="facBtn icon" title="הסרה" onClick=${() => remove(it.id)}><${Trash2} size=${14} color="#b02a37" /></button>`}</td>
        </tr>`;
      })}</tbody>
    </table></div>
    <div className="facLegend"><span><i style=${{ background: "#e3f3e6" }} />בוצע</span><span><i style=${{ background: "#f4f4f6" }} />לא רלוונטי — לא נספר</span></div>
    ${viewing && html`<${FacFileView} file=${viewing} onClose=${() => setViewing(null)} />`}<//>`;
}

// ----------------------------------------------------------------------------- the finishes list
// 06.11.26 — the products come from LLI (or are typed in); four documents per
// product, each V / not relevant / open. Every supplier picked joins the
// project's contacts (once, under "ספקים"), with what the catalogue knows
// about it. The service department lives in the suppliers' library: once it is
// there, the column is V by itself on every project.
const NEXT = { "": "v", v: "na", na: "", auto: "na" };
// A picture for a row: shrunk to fit the cell and the print (as LLI does).
function finThumb(file, max) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(fr.error);
    fr.onload = () => {
      const im = new Image();
      im.onerror = () => reject(new Error("image"));
      im.onload = () => {
        const k = Math.min(1, max / Math.max(im.naturalWidth || 1, im.naturalHeight || 1));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
        const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.85));
      };
      im.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}
function FinishesChapter({ data, edit, bar, projectName, print, flash, lliItems, contacts, catalog, onAddContacts, lib, reloadLib, projectId, boardExport }) {
  const [picking, setPicking] = useState(false);
  const [exportAsk, setExportAsk] = useState(null);   // "pdf" | "xlsx" — the report-details window
  const [mailOpen, setMailOpen] = useState(false);    // the envelope's window
  const finMsg = (data.msgs || {}).finishes ?? MSG_921;
  const [pick, setPick] = useState({});
  const [q, setQ] = useState("");
  const [svcFor, setSvcFor] = useState(null);     // supplier name whose service department is open
  const [tq, setTq] = useState("");               // 08.11.26 — free search over the table
  const rows = data.finishes || [];
  const patch = (id, fn) => edit((d) => { d.finishes = (d.finishes || []).map((r) => (r.id === id ? fn({ ...r }) : r)); return d; });
  const remove = (r) => {
    if (!confirm(`להסיר את "${r.desc || r.mark || "השורה"}" מהרשימה?`)) return;
    edit((d) => { d.finishes = (d.finishes || []).filter((x) => x.id !== r.id); return d; });
  };
  const have = new Set(rows.map((r) => r.code).filter(Boolean));
  const avail = (lliItems || []).filter((it) => !have.has(it.code));
  const qq = q.trim().toLowerCase();
  const shownAvail = avail.filter((it) => !qq || `${it.mark} ${it.desc} ${it.supplier} ${it.categoryLabel}`.toLowerCase().includes(qq));
  // A row picked from LLI shows LLI's picture until one of its own is set.
  const lliByCode = useMemo(() => { const m = {}; (lliItems || []).forEach((it) => { m[it.code] = it; }); return m; }, [lliItems]);
  // 08.11.26 — a row picked from LLI follows LLI: its category, type mark,
  // description, supplier and picture are LLI's, kept up to date here (and so
  // in the service departments and the prints, which read the stored row). A
  // row whose LLI line was deleted keeps what it had and says so.
  const fromLli = (r) => !!(r.code && lliByCode[r.code]);
  useEffect(() => {
    if (!lliItems) return;
    const want = (r) => {
      if (!r.code) return null;
      const it = lliByCode[r.code];
      if (!it) return r.lliGone ? null : { lliGone: true };
      const next = { category: it.categoryLabel || "", mark: it.mark || "", desc: it.descFull || it.desc || "", supplier: it.supplier || "", image: it.image || null };
      const ch = {};
      Object.keys(next).forEach((k) => { if ((r[k] || "") !== (next[k] || "")) ch[k] = next[k]; });
      if (r.lliGone) ch.lliGone = false;
      return Object.keys(ch).length ? ch : null;
    };
    if (!rows.some((r) => want(r))) return;
    edit((d) => { d.finishes = (d.finishes || []).map((r) => { const c = want(r); return c ? { ...r, ...c } : r; }); return d; });
  }, [lliItems, rows.length]);
  const imageOf = (r) => (fromLli(r) ? lliByCode[r.code].image : r.image) || null;
  const tqq = tq.trim().toLowerCase();
  const shownRows = rows.filter((r) => !tqq || [r.category, r.mark, r.desc, r.supplier, r.note].join(" ").toLowerCase().includes(tqq));
  const putImage = async (r, f) => {
    if (!f) return;
    try {
      const thumb = await finThumb(f, 640);
      patch(r.id, (x) => ({ ...x, image: thumb, noImage: false }));
      try { imgLibAdd({ projectId, projectName, source: "facility", dataUrl: thumb, file: f, label: [r.mark, r.desc].filter(Boolean).join(" \u00b7 ") || "תיק מתקן" }); } catch (e) {}
    } catch (e) { console.warn("[facility] image failed", e); flash("טעינת התמונה נכשלה"); }
  };

  // The suppliers of the rows just added, into the project's contacts — once
  // each, and filled from the catalogue when it knows the company.
  const addSuppliersToContacts = (names) => {
    if (!onAddContacts) return 0;
    const inContacts = new Set((contacts || []).filter((c) => c.group === "suppliers")
      .flatMap((c) => contactCoNames(c, catalog)));
    const add = [];
    Array.from(new Set(names.map((n) => String(n || "").trim()).filter(Boolean))).forEach((name) => {
      if (inContacts.has(coKey(name))) return;
      const co = (catalog.companies || []).find((x) => supLibNorm(x.he) === supLibNorm(name) || supLibNorm(x.en) === supLibNorm(name));
      const pp = co ? (catalog.people || []).find((x) => x.companyId === co.id) : null;
      add.push({
        id: `ct-${Date.now()}-${Math.round(Math.random() * 1e6)}`, group: "suppliers", disciplineId: null,
        companyId: co ? co.id : null, company: { he: name, en: (co && co.en) || "" },
        person: { ...((pp && pp.person) || { he: "", en: "" }) }, roleId: (pp && pp.roleId) || null,
        phone: (pp && pp.phone) || "", email: (pp && pp.email) || ""
      });
      inContacts.add(supLibNorm(name));
    });
    if (add.length) onAddContacts(add);
    return add.length;
  };
  const addPicked = () => {
    const chosen = avail.filter((it) => pick[it.code]);
    if (!chosen.length) { setPicking(false); return; }
    edit((d) => {
      d.finishes = (d.finishes || []).concat(chosen.map((it) => ({
        id: uid(), code: it.code, mark: it.mark, desc: it.descFull || it.desc, supplier: it.supplier, category: it.categoryLabel, image: it.image || null, note: "", cells: {}
      })));
      return d;
    });
    const n = addSuppliersToContacts(chosen.map((it) => it.supplier));
    setPick({}); setPicking(false); setQ("");
    flash(n ? `נוספו ${chosen.length} מוצרים · ${n} ספקים נוספו לאנשי הקשר` : `נוספו ${chosen.length} מוצרים`);
  };
  const addManual = () => edit((d) => { d.finishes = (d.finishes || []).concat([{ id: uid(), code: "", mark: "", desc: "", supplier: "", category: "", image: null, note: "", cells: {} }]); return d; });
  const subject = `${projectName || ""} – תיק מתקן – הוראות תחזוקה, אחריות, ת"י 755 ומחלקת בדק`.replace(/^ – /, "");
  const suppliersOpen = Array.from(new Set(rows.filter((r) => finRowState(r, lib) === "open").map((r) => r.supplier).filter(Boolean)));
  const mailOf = (name) => {
    const c = (contacts || []).find((x) => x.group === "suppliers" && supLibNorm((x.company && (x.company.he || x.company.en)) || "") === supLibNorm(name));
    return c && String(c.email || "").includes("@") ? c.email.trim() : "";
  };
  const openEmails = suppliersOpen.map(mailOf).filter(Boolean);
  const listId = "facSupHints";
  const supNames = Array.from(new Set((lib || []).map((s) => s.name).concat(rows.map((r) => r.supplier)).filter(Boolean))).sort();

  // ------------------------------------------------ PDF / Excel (06.11.26)
  // The columns that came from LLI, the four documents and the notes — in the
  // boards' print design, ordered by category with a heading for each, the
  // pictures inside their cells, done rows in green.
  const REPORT = "רשימת חומרי גמר – תיק מתקן";
  const finTitles = () => ({
    title: (projectName || "").trim() || REPORT,
    subtitle: REPORT,
    date: `תאריך הנפקת דוח ${boardExport && boardExport.fmtDate ? boardExport.fmtDate(new Date().toISOString().slice(0, 10)) : new Date().toLocaleDateString("he-IL")}`
  });
  const doExport = async (kind, hdr) => {
    if (!boardExport || !rows.length) return;
    const H = hdr || finTitles();
    // 08.11.26 — the PDF: no maintenance / warranty / 755 columns, and the
    // service department written out (name, phone, mobile, e-mail); upright.
    const pdf = kind === "pdf";
    const cols = pdf ? FIN_COLS.filter(([k]) => k === "service") : FIN_COLS;
    const head = ["קטגוריה", "איפיון", "תיאור הסעיף", "ספק", "תמונה"].concat(cols.map(([, l]) => l)).concat(["הערות"]);
    const imgCol = 4;
    const widths = pdf ? [11, 9, 26, 12, 11, 18, 13] : [13, 8, 24, 14, 11, 10, 9, 8, 10, 18];
    const svcTxt = (r) => {
      const sv = ((supLibFind(lib, r.supplier) || {}).data || {}).service || {};
      const lines = [sv.name, sv.phone && `טלפון ${sv.phone}`, sv.mobile && `נייד ${sv.mobile}`, sv.email].filter((x) => String(x || "").trim());
      return finCell(r, "service", lib) === "na" ? "לא רלוונטי" : lines.join("\n");
    };
    const cellTxt = (v) => (v === "v" || v === "auto" ? "V" : v === "na" ? "לא רלוונטי" : "");
    const cats = [];
    rows.forEach((r) => { const c = String(r.category || "").trim() || "ללא קטגוריה"; if (!cats.includes(c)) cats.push(c); });
    const body = [], imgs = [], tone = [], secs = [], ranks = [];
    rows.forEach((r) => {
      const c = String(r.category || "").trim() || "ללא קטגוריה";
      body.push([String(r.category || "").trim(), r.mark || "", r.desc || "", r.supplier || "", ""]
        .concat(cols.map(([k]) => (pdf && k === "service" ? svcTxt(r) : cellTxt(finCell(r, k, lib))))).concat([r.note || ""]));
      imgs.push(imageOf(r));
      const st = finRowState(r, lib);
      tone.push(st === "done" ? "ok" : "");
      secs.push(c); ranks.push(cats.indexOf(c));
    });
    const O = boardExport.orderBy({ body, imgs, tone }, secs, ranks);
    const toneRows = H.tones === false ? null : O.tone;
    try {
      if (kind === "pdf") {
        boardExport.pdf({
          title: H.title, subtitle: H.subtitle, issuedLabel: H.date,
          fileName: boardExport.fileName(REPORT, ""),
          head, body: O.body, widths, sections: O.secs, imgCol, imgs: O.imgs, toneRows, noStamp: true, portrait: true
        });
      } else {
        const res = await boardExport.xlsx({
          title: H.title, subtitle: [H.subtitle, H.date].filter((x) => String(x || "").trim()).join(" \u00b7 "),
          sheetName: "חומרי גמר", fileName: boardExport.fileName(REPORT, "xlsx"),
          head, body: O.body, sections: O.sections, widths, colTypes: head.map(() => "text"),
          imgCol, imgs: O.imgs, toneRows
        });
        if (res && res.styled === false) flash("הקובץ נשמר ללא עיצוב");
      }
    } catch (e) { console.warn("[facility] export failed", e); flash("ההפקה נכשלה"); }
  };

  return html`<${F}>
    ${bar(html`<${F}>
      <button type="button" className="facBtn" onClick=${() => setPicking((x) => !x)}><${ListPlus} size=${15} strokeWidth=${2.2} /> בחירה מתוך LLI</button>
      <button type="button" className="facBtn" onClick=${addManual}><${Plus} size=${15} strokeWidth=${2.4} /> שורה</button>
      <button type="button" className="facBtn icon" title="נוסח ההודעה לספקים"
        onClick=${() => setMailOpen(true)}><${Mail} size=${16} /></button>
      ${boardExport && html`<${F}>
        <button type="button" className="facBtn" disabled=${!rows.length} title="הדפסת רשימת חומרי הגמר ל-PDF" onClick=${() => setExportAsk("pdf")}><${FileText} size=${15} /> PDF</button>
        <button type="button" className="facBtn" disabled=${!rows.length} title="רשימת חומרי הגמר לאקסל, עם התמונות" onClick=${() => setExportAsk("xlsx")}><${FileSpreadsheet} size=${15} /> Excel</button><//>`}<//>`)}
    ${exportAsk && html`<${PrintLangAsk} startLang="he" titles=${finTitles}
      onPick=${(lg, who, hdr) => { const k = exportAsk; setExportAsk(null); doExport(k, hdr); }} onClose=${() => setExportAsk(null)} />`}
    ${mailOpen && html`<${MailMenu} text=${finMsg} subject=${subject} bcc=${openEmails.join(",")} flash=${flash} onClose=${() => setMailOpen(false)}
      onSave=${(t) => edit((d) => { d.msgs = d.msgs || {}; d.msgs.finishes = t; return d; })} />`}
    ${picking && html`<div className="facPick">
      <div className="facPickBar">
        <span style=${{ fontWeight: 800 }}>מוצרים מתוך LLI (${avail.length})</span>
        <span className="facPickSearch"><${Search} size=${14} /><input value=${q} placeholder="חיפוש" onChange=${(e) => setQ(e.target.value)} /></span>
        <label className="facPickAll"><input type="checkbox" checked=${shownAvail.length > 0 && shownAvail.every((it) => pick[it.code])}
          onChange=${(e) => { const n = { ...pick }; shownAvail.forEach((it) => { n[it.code] = e.target.checked; }); setPick(n); }} /> סימון הכול</label>
        <button type="button" className="facBtn primary" onClick=${addPicked}>הוספה לרשימה (${avail.filter((it) => pick[it.code]).length})</button>
        <button type="button" className="facBtn icon" title="סגירה" onClick=${() => setPicking(false)}><${X} size=${15} /></button>
      </div>
      ${avail.length === 0 && html`<p className="facEmpty">כל המוצרים של LLI כבר ברשימה.</p>`}
      ${shownAvail.length > 0 && html`<div className="facPickRow" style=${{ cursor: "default", fontWeight: 800, fontSize: 12, color: "#5b5e66", background: "#f4f6f9" }}>
        <span></span><span className="c">קטגוריה</span><span className="m">איפיון</span><span>תיאור הסעיף</span><span className="s">ספק</span><span style=${{ textAlign: "center" }}>תמונה</span></div>`}
      <div className="facPickList">${shownAvail.map((it) => html`<label key=${it.code} className="facPickRow">
        <input type="checkbox" checked=${!!pick[it.code]} onChange=${(e) => setPick({ ...pick, [it.code]: e.target.checked })} />
        <span className="c">${it.categoryLabel || ""}</span><b className="m" dir="ltr">${it.mark || ""}</b><span className="d">${it.desc || it.code}</span>
        <span className="s">${it.supplier || "— ללא ספק —"}</span>
        <span className="pic">${it.image ? html`<img src=${it.image} alt="" />` : null}</span>
      </label>`)}</div>
    </div>`}
    <datalist id=${listId}>${supNames.map((h) => html`<option key=${h} value=${h} />`)}</datalist>
    <div className="finSearch"><${Search} size=${14} /><input value=${tq} placeholder="חיפוש חופשי ברשימה" onChange=${(e) => setTq(e.target.value)} />
      ${tq && html`<button type="button" title="ניקוי" onClick=${() => setTq("")}><${X} size=${13} /></button>`}</div>
    <div className="facWin finWin"><table className="finTbl">
      <thead><tr><th className="fC">קטגוריה</th><th className="fM">איפיון</th><th className="fD">תיאור הסעיף</th><th className="fS">ספק</th><th className="fP">תמונה</th>
        ${FIN_COLS.map(([k, l]) => html`<th key=${k} className="fK">${l}</th>`)}<th>הערות</th><th className="fA"></th></tr></thead>
      <tbody>
        ${rows.length === 0 && html`<tr><td colSpan=${7 + FIN_COLS.length} className="facEmpty">הרשימה ריקה — לחצי על "בחירה מתוך LLI"</td></tr>`}
        ${rows.length > 0 && shownRows.length === 0 && html`<tr><td colSpan=${7 + FIN_COLS.length} className="facEmpty">לא נמצאו שורות לחיפוש</td></tr>`}
        ${shownRows.map((r) => {
          const rs = finRowState(r, lib);
          // 08.11.26 — what came from LLI is text, not a field: it changes on LLI.
          // A row added by hand (no LLI line) keeps its fields.
          const ro = !!r.code;
          const txt = (v, cls, dir) => html`<div className=${`finTx ${cls || ""}`} dir=${dir || "auto"}>${v || "—"}</div>`;
          return html`<tr key=${r.id} className=${rs === "done" ? "ok" : rs === "na" ? "na" : ""}>
            <td className="fC">${ro ? txt(r.category) : html`<input className="facIn" style=${{ fontSize: 12.5 }} value=${r.category || ""} onChange=${(e) => patch(r.id, (x) => ({ ...x, category: e.target.value }))} />`}</td>
            <td className="fM">${ro ? txt(r.mark, "m", "ltr") : html`<input className="facIn" dir="ltr" value=${r.mark || ""} onChange=${(e) => patch(r.id, (x) => ({ ...x, mark: e.target.value }))} />`}</td>
            <td className="lbl fD">${ro ? html`<${F}>${txt(r.desc, "d")}${r.lliGone && html`<span className="finGone">הוסר מ‑LLI</span>`}<//>`
              : html`<input className="facIn" value=${r.desc || ""} onChange=${(e) => patch(r.id, (x) => ({ ...x, desc: e.target.value }))} />`}</td>
            <td className="fS">${ro ? txt(r.supplier) : html`<input className="facIn" list=${listId} value=${r.supplier || ""} placeholder="שם הספק"
              onChange=${(e) => patch(r.id, (x) => ({ ...x, supplier: e.target.value }))}
              onBlur=${(e) => { if (e.target.value.trim()) addSuppliersToContacts([e.target.value]); }} />`}</td>
            <td className="fP">${(() => {
              const src = imageOf(r);
              if (ro) return html`<div className="finPic ro">${src ? html`<img src=${src} alt="" />` : html`<${ImagePlus} size=${16} />`}</div>`;
              return html`<div className="finPic" title="לחיצה: החלפת תמונה · לחצן ימני: ספריית התמונות"
                onClick=${(e) => imgAsk(e, { projectId, onFile: (f) => putImage(r, f) })}
                ...${imgPickProps({ projectId, onFile: (f) => putImage(r, f) })}>
                ${src ? html`<img src=${src} alt="" />` : html`<${ImagePlus} size=${16} />`}
                ${src && html`<button type="button" className="finPicX" title="הסרת התמונה"
                  onClick=${(e) => { e.stopPropagation(); patch(r.id, (x) => ({ ...x, image: null, noImage: true })); }}><${X} size=${11} /></button>`}
              </div>`;
            })()}</td>
            ${FIN_COLS.map(([k]) => {
              const v = finCell(r, k, lib);
              // 08.11.26 — the service department: a round V when the suppliers'
              // library has its details; pressed, a window with them.
              const svc = k === "service";
              // 08.11.26 — every circle: one press green, another grey (not
              // relevant), another empty. The colour is in the circle only. The
              // service department's details open from the eye beside it.
              const hasSvc = svc && r.supplier && supLibHasService(supLibFind(lib, r.supplier));
              return html`<td key=${k} className="fK">
                <div className="finK">
                <button type="button" className=${`tri ${v === "auto" ? "v" : v}`}
                  title=${v === "na" ? "לא רלוונטי — לחיצה מנקה" : "לחיצה: V ← לא רלוונטי ← ריק"}
                  onClick=${() => patch(r.id, (x) => ({ ...x, cells: { ...(x.cells || {}), [k]: NEXT[v] } }))}>${v === "v" || v === "auto" ? "✓" : v === "na" ? html`<${Ban} size=${15} strokeWidth=${2.2} />` : ""}</button>
                ${svc && r.supplier && html`<button type="button" className=${`finEye ${hasSvc ? "on" : ""}`} title=${hasSvc ? "פרטי מחלקת הבדק" : "הוספת פרטי מחלקת בדק"}
                  onClick=${() => setSvcFor({ name: r.supplier, rowId: r.id })}><${Eye} size=${14} /></button>`}
                </div></td>`;
            })}
            <td className="finNote"><input className="facIn" value=${r.note || ""} placeholder="הערות"
              onChange=${(e) => patch(r.id, (x) => ({ ...x, note: e.target.value }))} /></td>
            <td className="fA" style=${{ whiteSpace: "nowrap" }}>
              ${mailOf(r.supplier) && html`<button type="button" className="facBtn icon" title="מייל לספק"
                onClick=${() => openMail({ to: mailOf(r.supplier), subject, body: finMsg })}><${Mail} size=${14} /></button>`}
              <button type="button" className="facBtn icon" title="הסרה" onClick=${() => remove(r)}><${Trash2} size=${14} color="#b02a37" /></button>
            </td>
          </tr>`;
        })}
      </tbody>
    </table></div>
    ${svcFor && html`<div className="facScrim" onClick=${() => setSvcFor(null)}><div className="facMailWin svcWin" onClick=${(e) => e.stopPropagation()}>
      <${ServiceBox} name=${svcFor.name} lib=${lib} reloadLib=${reloadLib} flash=${flash} print=${print} rows=${rows} onClose=${() => setSvcFor(null)}
        na=${(() => { const r = rows.find((x) => x.id === svcFor.rowId); return !!r && finCell(r, "service", lib) === "na"; })()}
        onNa=${() => { const id = svcFor.rowId; patch(id, (x) => ({ ...x, cells: { ...(x.cells || {}), service: ((x.cells || {}).service === "na" ? "" : "na") } })); setSvcFor(null); }} /></div></div>`}
    <div className="facLegend">
      <span><i style=${{ background: "#cfead6", borderRadius: "50%" }} />V — התקבל</span>
      <span><i style=${{ background: "#e9ebef", borderRadius: "50%" }} />לא רלוונטי</span>
      <span>פרטי מחלקת בדק שבמאגר הספקים מסומנים V מעצמם · העין מציגה אותם</span>
    </div><//>`;
}

// The service department of one supplier — kept in the suppliers' library, so
// it is filled once and counts on every project.
function ServiceBox({ name, lib, reloadLib, flash, print, rows, onClose, na, onNa }) {
  const cur = supLibFind(lib, name);
  const [v, setV] = useState(() => ({ ...(((cur || {}).data || {}).service || {}) }));
  const has = supLibHasService(cur);
  // 08.11.26 — the details first, to read; editing when there are none yet or
  // when she asks for it.
  const [editing, setEditing] = useState(!has);
  const [busy, setBusy] = useState(false);
  const FIELDS = [["name", "שם איש קשר"], ["phone", "טלפון"], ["mobile", "נייד"], ["email", "מייל"]];
  const save = async () => {
    setBusy(true);
    try {
      const base = cur || { name, data: {} };
      await supLibSave({ ...base, name: base.name || name, data: { ...(base.data || {}), service: v } });
      await reloadLib(true);
      flash("פרטי מחלקת הבדק נשמרו במאגר הספקים");
      onClose();
    } catch (e) {
      flash("השמירה במאגר נכשלה: " + ((e && e.message) || ""));
    } finally { setBusy(false); }
  };
  return html`<div className="svcBox">
    <div className="svcHead">
      <button type="button" className="svcX" title="סגירה" onClick=${onClose}><${X} size=${18} /></button>
      <b>פרטי מחלקת בדק · ${name}${cur ? "" : " (ספק חדש במאגר)"}</b>
    </div>
    ${editing
      ? html`<div className="facSvcGrid">
          ${FIELDS.map(([k, l]) => html`
            <label key=${k}>${l}<input className="facIn" dir=${k === "name" ? "rtl" : "ltr"} value=${v[k] || ""} onChange=${(e) => setV({ ...v, [k]: e.target.value })} /></label>`)}
        </div>`
      : html`<div className="svcRead">
          ${FIELDS.map(([k, l]) => html`<div key=${k}><span>${l}</span>${k === "email" && v[k] ? html`<a href=${"mailto:" + v[k]} dir="ltr">${v[k]}</a>`
            : (k === "phone" || k === "mobile") && v[k] ? html`<a href=${"tel:" + v[k]} dir="ltr">${v[k]}</a>` : html`<b dir=${k === "name" ? "rtl" : "ltr"}>${v[k] || "—"}</b>`}</div>`)}
        </div>`}
    <div style=${{ display: "flex", gap: 8, justifyContent: "center", marginTop: 12, flexWrap: "wrap" }}>
      ${editing
        ? html`<button type="button" className="facBtn primary" disabled=${busy} onClick=${save}><${Save} size=${15} /> שמירה במאגר הספקים</button>`
        : html`<button type="button" className="facBtn" onClick=${() => setEditing(true)}><${Pencil} size=${14} /> עריכה</button>`}
      <button type="button" className="facBtn" onClick=${() => print && print.serviceSheet([{ name, product: rows.filter((r) => r.supplier === name).map((r) => r.desc).join(", "), service: v }])}><${Printer} size=${15} /> PDF</button>
      ${onNa && html`<button type="button" className="facBtn" onClick=${onNa}>${na ? "ביטול לא רלוונטי" : "לא רלוונטי לשורה"}</button>`}
    </div>
  </div>`;
}

// ----------------------------------------------------------------------------- the service departments
// 06.11.26 — the list handed over at the end of the project: for every
// supplier, its logo, the person the project knows there (from the contacts),
// its service department (kept in the suppliers' library — filled once, there
// on every project), when to call, and the products whose warranty came in
// (the V of "כתב אחריות" in the finishes list), one under the other.
function ServiceChapter({ data, edit, bar, print, flash, contacts, catalog, lib, reloadLib, projectId, projectName, boardExport }) {
  const [adding, setAdding] = useState(false);
  const [nm, setNm] = useState("");
  const names = serviceSuppliers(data);
  const rows = data.finishes || [];
  const peopleOf = (name) => (contacts || []).filter((c) => c.group === "suppliers" && contactCoNames(c, catalog).includes(coKey(name)))
    .map((c) => ({ name: (c.person && (c.person.he || c.person.en)) || "", phone: c.phone || "", email: c.email || "" }))
    .filter((p) => p.name || p.phone || p.email);
  const mine = (name) => rows.filter((r) => supLibNorm(r.supplier) === supLibNorm(name));
  const warrantyOf = (name) => mine(name).filter((r) => ((r.cells || {}).warranty || "") === "v");
  // 06.11.26 — the cell turns green only once every product of the supplier
  // has its warranty V in the finishes list ("ל״ר" products do not count).
  const warrantyAll = (name) => {
    const need = mine(name).filter((r) => ((r.cells || {}).warranty || "") !== "na");
    return need.length > 0 && need.every((r) => ((r.cells || {}).warranty || "") === "v");
  };
  const noteOf = (name) => ((data.serviceNotes || {})[supLibNorm(name)] || "");
  const add = () => {
    const v = nm.trim();
    if (!v) return;
    edit((d) => {
      d.serviceHidden = (d.serviceHidden || []).filter((x) => supLibNorm(x) !== supLibNorm(v));
      if (!serviceSuppliers(d).some((x) => supLibNorm(x) === supLibNorm(v))) d.serviceExtra = [...(d.serviceExtra || []), v];
      return d;
    });
    setNm(""); setAdding(false);
  };
  const hide = (name) => {
    if (!confirm(`להוריד את "${name}" מרשימת מחלקות הבדק של הפרויקט?\n(הפרטים נשארים במאגר הספקים)`)) return;
    edit((d) => {
      d.serviceExtra = (d.serviceExtra || []).filter((x) => supLibNorm(x) !== supLibNorm(name));
      if (serviceSuppliers(d).some((x) => supLibNorm(x) === supLibNorm(name))) d.serviceHidden = [...(d.serviceHidden || []), name];
      return d;
    });
  };
  const doPrint = () => {
    if (!names.length) return;
    print.serviceBook(names.map((name) => {
      const e = supLibFind(lib, name);
      return {
        name, logo: ((e || {}).data || {}).logo || null, people: peopleOf(name),
        service: ((e || {}).data || {}).service || {},
        warranty: warrantyOf(name).map((r) => ({ mark: r.mark || "", desc: r.desc || "" })),
        products: mine(name).map((r) => ({ mark: r.mark || "", desc: r.desc || "" })),
        note: noteOf(name)
      };
    }));
  };
  const supHints = Array.from(new Set((lib || []).map((x) => x.name).filter(Boolean))).sort();

  return html`<${F}>
    ${bar(html`<${F}>
      <button type="button" className="facBtn" onClick=${() => setAdding((a) => !a)}><${Plus} size=${15} strokeWidth=${2.4} /> ספק</button>
      <button type="button" className="facBtn" disabled=${!names.length} title="דף לכל ספק, עם כל פרטי מחלקת הבדק שלו" onClick=${doPrint}><${FileText} size=${15} /> PDF דף לספק</button>
      <${ListExport} boardExport=${boardExport} projectName=${projectName} report="פרטי מחלקת בדק – תיק מתקן" sheetName="מחלקות בדק" flash=${flash}
        disabled=${!names.length} portrait=${false} build=${() => {
          const head = ["ספק", "איש קשר בפרויקט", "מחלקת בדק – איש קשר", "טלפון", "נייד", "מייל", "כתבי אחריות שהתקבלו", "הערות"];
          const widths = [12, 15, 12, 10, 10, 14, 15, 12];
          const body = [], tone = [];
          names.forEach((name) => {
            const sv = ((supLibFind(lib, name) || {}).data || {}).service || {};
            const ppl = peopleOf(name).map((p) => [p.name, p.phone, p.email].filter(Boolean).join(" · ")).join("\n");
            const war = warrantyOf(name).map((r) => r.mark || r.desc || "").filter(Boolean).join("\n");
            body.push([name, ppl, sv.name || "", sv.phone || "", sv.mobile || "", sv.email || "", war, noteOf(name)]);
            tone.push(warrantyAll(name) ? "ok" : "");
          });
          return { head, body, widths, tone };
        }} /><//>`)}
    ${adding && html`<div className="facBar">
      <input className="facIn" style=${{ maxWidth: 320 }} autoFocus placeholder="שם הספק" list="svcSupHints" value=${nm}
        onChange=${(e) => setNm(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter") add(); if (e.key === "Escape") setAdding(false); }} />
      <datalist id="svcSupHints">${supHints.map((h) => html`<option key=${h} value=${h} />`)}</datalist>
      <button type="button" className="facBtn primary" onClick=${add}>הוספה</button>
      <button type="button" className="facBtn" onClick=${() => setAdding(false)}>ביטול</button>
    </div>`}
    <div className="facWin"><table className="svcTbl">
      <colgroup><col style=${{ width: "9%" }} /><col style=${{ width: "13%" }} /><col style=${{ width: "17%" }} /><col style=${{ width: "24%" }} />
        <col style=${{ width: "14%" }} /><col style=${{ width: "19%" }} /><col style=${{ width: "4%" }} /></colgroup>
      <thead><tr><th>לוגו</th><th>ספק</th><th>איש קשר בפרויקט</th>
        <th className="grp">מחלקת בדק ושירות</th><th>כתבי אחריות שהתקבלו</th><th>הערות</th><th></th></tr></thead>
      <tbody>
        ${names.length === 0 && html`<tr><td colSpan=${7} className="facEmpty">אין עדיין ספקים — הם נכנסים מעצמם מרשימת חומרי הגמר, או בלחיצה על "+ ספק"</td></tr>`}
        ${names.map((name, i) => html`<${SvcRow} key=${supLibNorm(name)} i=${i} name=${name} lib=${lib} reloadLib=${reloadLib} flash=${flash} projectId=${projectId}
          people=${peopleOf(name)} warranty=${warrantyOf(name)} warrantyAll=${warrantyAll(name)} note=${noteOf(name)}
          onNote=${(t) => edit((d) => { d.serviceNotes = { ...(d.serviceNotes || {}), [supLibNorm(name)]: t }; return d; })}
          onHide=${() => hide(name)} />`)}
      </tbody>
    </table></div>
<//>`;
}
function SvcRow({ i, name, lib, reloadLib, flash, projectId, people, warranty, warrantyAll, note, onNote, onHide }) {
  const entry = supLibFind(lib, name);
  const libSvc = ((entry || {}).data || {}).service || {};
  const logo = ((entry || {}).data || {}).logo || null;
  const [v, setV] = useState(libSvc);
  const [dirty, setDirty] = useState(false);
  // What the library knows fills the row by itself; her typing wins until saved.
  useEffect(() => { if (!dirty) setV(libSvc); }, [entry && entry.id, JSON.stringify(libSvc)]);
  const saveLib = async (patch) => {
    try {
      const cur = supLibFind(lib, name);
      const base = cur || { name, data: {} };
      await supLibSave({ ...base, name: base.name || name, data: { ...(base.data || {}), ...patch(base.data || {}) } });
      await reloadLib(true);
      return true;
    } catch (e) { flash("השמירה במאגר הספקים נכשלה: " + ((e && e.message) || "")); return false; }
  };
  const commit = async () => {
    if (!dirty) return;
    if (await saveLib((d) => ({ service: { ...(d.service || {}), ...v } }))) { setDirty(false); flash("נשמר במאגר הספקים"); }
  };
  const set = (k, val) => { setV((x) => ({ ...x, [k]: val })); setDirty(true); };
  const putLogo = async (f) => {
    if (!f) return;
    try { const t = await finThumb(f, 400); if (await saveLib(() => ({ logo: t }))) flash("הלוגו נשמר במאגר הספקים"); }
    catch (e) { flash("טעינת הלוגו נכשלה"); }
  };
  const inp = (k, ph, dir) => html`<input className="facIn svcIn" dir=${dir || "rtl"} placeholder=${ph} value=${v[k] || ""}
    onChange=${(e) => set(k, e.target.value)} onBlur=${commit} onKeyDown=${(e) => { if (e.key === "Enter") e.target.blur(); }} />`;
  const has = supLibHasService(entry);
  return html`<tr>
    <td><div className="svcLogo" title="לוגו הספק — לחיצה להעלאה · לחצן ימני: ספריית התמונות"
      onClick=${(e) => imgAsk(e, { projectId, onFile: putLogo })} ...${imgPickProps({ projectId, onFile: putLogo })}>
      ${logo ? html`<img src=${logo} alt="" />` : html`<${ImagePlus} size=${17} />`}
      ${logo && html`<button type="button" className="finPicX" title="הסרת הלוגו"
        onClick=${async (e) => { e.stopPropagation(); if (await saveLib(() => ({ logo: null }))) flash("הלוגו הוסר"); }}><${X} size=${11} /></button>`}
    </div></td>
    <td><div className="svcName">${name}</div>
      <div className=${`svcLib ${entry ? "" : "new"}`}>${entry ? (has ? "✓ במאגר הספקים" : "במאגר — חסרים פרטי בדק") : "ספק חדש במאגר"}</div></td>
    <td><div className="svcPpl">${people.length ? people.map((p, k) => html`<div key=${k} className="p">
      <b>${p.name}</b>${p.phone && html`<div dir="ltr" style=${{ textAlign: "center" }}><a href=${"tel:" + p.phone.replace(/[^0-9+]/g, "")}>${p.phone}</a></div>`}
      ${p.email && html`<div dir="ltr" style=${{ textAlign: "center" }}><a href=${"mailto:" + p.email}>${p.email}</a></div>`}</div>`)
      : html`<span style=${{ color: "#a6a9b0" }}>אין איש קשר לספק באנשי הקשר של הפרויקט</span>`}</div></td>
    <td className="svcCell">
      ${[["name", "איש קשר"], ["phone", "טלפון"], ["mobile", "נייד"], ["email", "מייל"]].map(([k, l]) => html`<div key=${k} className="svcLine"><span>${l}</span>${inp(k, l, k === "name" ? void 0 : "ltr")}</div>`)}
    </td>
    <td className=${warrantyAll ? "svcWarOn" : ""}><div className="svcWar">
      ${warranty.length ? html`${warrantyAll && html`<span className="ok">✓ התקבל כתב אחריות</span>`}${warranty.map((r) => html`<div key=${r.id} className="m" title=${r.desc || ""}>${r.mark || r.desc || "—"}</div>`)}`
        : html`<span style=${{ color: "#a6a9b0" }}>—</span>`}</div></td>
    <td className="svcNoteCell"><textarea className="facIn svcNote" placeholder="הערות" value=${note}
      onChange=${(e) => onNote(e.target.value)} /></td>
    <td><button type="button" className="facBtn icon" title="הורדה מהרשימה" onClick=${onHide}><${Trash2} size=${14} color="#b02a37" /></button></td>
  </tr>`;
}

// ----------------------------------------------------------------------------- chapter 9: AS MADE per floor
function AsMadeChapter({ ch, data, edit, bar, floors, projectName, flash, boardExport }) {
  const [fl, setFl] = useState("");
  const am = data.asMade || {};
  const setCell = (id, f, val) => edit((d) => {
    d.asMade = d.asMade || {};
    const cur = d.asMade[id] || {};
    d.asMade[id] = { ...cur, floors: { ...(cur.floors || {}), [f]: val } };
    return d;
  });
  const setNa = (id, val) => edit((d) => { d.asMade = d.asMade || {}; d.asMade[id] = { ...(d.asMade[id] || {}), na: val }; return d; });
  const addFloor = () => {
    const v = fl.trim();
    if (!v || floors.includes(v)) { setFl(""); return; }
    edit((d) => { d.floors = [...(d.floors || []), v]; return d; });
    setFl("");
  };
  const removeFloor = (f) => edit((d) => { d.floors = (d.floors || []).filter((x) => x !== f); return d; });

  return html`<${F}>
    ${bar(html`<div className="facFloors"><span style=${{ fontWeight: 700, fontSize: 13 }}>קומות:</span>
      ${floors.map((f) => html`<span key=${f} className="chip">${f}<button type="button" title="הסרת קומה" onClick=${() => removeFloor(f)}><${X} size=${12} /></button></span>`)}
      <input className="facIn" style=${{ width: 70, minWidth: 0 }} placeholder="קומה" value=${fl}
        onChange=${(e) => setFl(e.target.value)} onKeyDown=${(e) => { if (e.key === "Enter") addFloor(); }} />
      <button type="button" className="facBtn icon" title="הוספת קומה" onClick=${addFloor}><${Plus} size=${14} strokeWidth=${2.4} /></button>
    </div>
    <${ListExport} boardExport=${boardExport} projectName=${projectName} report=${`${ch.he} – תיק מתקן`} sheetName="AS MADE" flash=${flash}
      disabled=${!floors.length} portrait=${() => floors.length <= 6} build=${() => {
        const head = ["סוג תוכנית"].concat(floors.map((f) => `קומה ${f}`)).concat(["לא רלוונטי"]);
        const rest = 100 - 28;
        const each = Math.round((rest / (floors.length + 1)) * 10) / 10;
        const widths = [28].concat(floors.map(() => each)).concat([each]);
        const body = [], tone = [];
        (ch.items || []).forEach(([id, label]) => {
          const s = am[id] || {};
          const all = floors.length > 0 && floors.every((f) => (s.floors || {})[f]);
          body.push([label].concat(floors.map((f) => (!s.na && (s.floors || {})[f] ? "V" : ""))).concat([s.na ? "V" : ""]));
          tone.push(s.na ? "na" : all ? "ok" : "");
        });
        return { head, body, widths, tone };
      }} />`)}
    ${floors.length === 0 && html`<p className="facEmpty">אין קומות לפרויקט — הוסיפי קומות למעלה, ולכל אחת יופיע סימון.</p>`}
    ${floors.length > 0 && html`<${F}><div className="facWin"><table>
      <thead><tr><th style=${{ textAlign: "start" }}>סוג תוכנית</th>
        ${floors.map((f) => html`<th key=${f}>קומה ${f}</th>`)}<th>לא רלוונטי</th></tr></thead>
      <tbody>${(ch.items || []).map(([id, label], i) => {
        const s = am[id] || {};
        const all = floors.every((f) => (s.floors || {})[f]);
        return html`<tr key=${id} className=${s.na ? "na" : all ? "ok" : ""}>
          <td className="lbl">${label}</td>
          ${floors.map((f) => {
            const on = !!(s.floors || {})[f];
            return html`<td key=${f} className=${!s.na && on ? "cellV" : ""}>
              <input type="checkbox" className="doneBox" checked=${on} disabled=${!!s.na} onChange=${(e) => setCell(id, f, e.target.checked)} /></td>`;
          })}
          <td><input type="checkbox" className="naBox" checked=${!!s.na} onChange=${(e) => setNa(id, e.target.checked)} /></td>
        </tr>`;
      })}</tbody>
    </table></div>
    <div className="facLegend"><span><i style=${{ background: "#e3f3e6" }} />הקומה סומנה — השורה ירוקה כשכל הקומות סומנו</span><span><i style=${{ background: "#f4f4f6" }} />לא רלוונטי — לא נספר</span></div><//>`}<//>`;
}

// ----------------------------------------------------------------------------- service-department sheet (PDF)
// The display instructions for this PDF are still to come from her; until then it is
// the house paper (same shell as the contacts sheet): logos, title, one table.
export function makeFacilityPrint({ projectName, brand, accent, paginateJs, whenPaged }) {
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return {
    // 06.11.26 — a page for every supplier: its logo and name, the person the
    // project knows there, its service department, when to call, and the
    // products whose warranty came in.
    serviceBook(list) {
      const b = brand || {};
      const acc = accent || "#14265e";
      const tel = (x) => (x ? `<a href="tel:${esc(String(x).replace(/[^0-9+]/g, ""))}">${esc(x)}</a>` : "");
      const mail = (x) => (x ? `<a href="mailto:${esc(x)}">${esc(x)}</a>` : "");
      const nl = (x) => esc(x).replace(/\n/g, "<br>");
      const rows = [];
      (list || []).forEach((s) => {
        const sec = esc(s.name);
        const v = s.service || {};
        const R = (cls, inner) => rows.push(`<tr class="${cls}" data-sec="${sec}">${inner}</tr>`);
        const kv = (k, val) => { if (String(val || "").trim()) R("kv", `<td class="k">${esc(k)}</td><td class="v">${val}</td>`); };
        // 01.12.26 — the supplier's name is the blue band at the top of its
        // page; under it only the logo, when there is one (the name was twice).
        if (s.logo) R("top", `<td colspan="2"><div class="supTop"><img src="${s.logo}" alt=""></div></td>`);
        R("grp", `<td colspan="2">מחלקת בדק ושירות</td>`);
        const svcAny = ["name", "phone", "mobile", "email", "when"].some((k) => String(v[k] || "").trim());
        if (!svcAny) R("kv", `<td class="k">פרטים</td><td class="v muted">טרם התקבלו</td>`);
        kv("איש קשר", esc(v.name)); kv("טלפון", tel(v.phone)); kv("נייד", tel(v.mobile)); kv("מייל", mail(v.email)); kv("מתי ולמה לפנות", nl(v.when));
        if ((s.people || []).length) {
          R("grp", `<td colspan="2">איש קשר בפרויקט</td>`);
          s.people.forEach((p) => R("kv", `<td class="k">${esc(p.name) || "—"}</td><td class="v">${[tel(p.phone), mail(p.email)].filter(Boolean).join(" &nbsp;·&nbsp; ")}</td>`));
        }
        R("grp", `<td colspan="2">כתבי אחריות שהתקבלו</td>`);
        if ((s.warranty || []).length) s.warranty.forEach((w) => R("kv war", `<td class="k mk">${esc(w.mark) || "—"}</td><td class="v">${esc(w.desc)}</td>`));
        else R("kv", `<td class="k">—</td><td class="v muted">לא התקבל כתב אחריות</td>`);
        if ((s.products || []).length) {
          R("grp", `<td colspan="2">מוצרים שסופקו לפרויקט</td>`);
          s.products.forEach((w) => R("kv", `<td class="k mk">${esc(w.mark) || "—"}</td><td class="v">${esc(w.desc)}</td>`));
        }
        if (String(s.note || "").trim()) { R("grp", `<td colspan="2">הערות</td>`); R("kv", `<td colspan="2" class="v">${nl(s.note)}</td>`); }
      });
      const logo = b.logoUrl ? `<img src="${b.logoUrl}" alt="logo">` : "<span></span>";
      const clientLogo = b.clientLogoUrl ? `<img class="clientLogo" src="${b.clientLogoUrl}" alt="logo">` : "<span></span>";
      const footBlock = b.footerImg ? `<div class="footImg" id="footimg"><img src="${b.footerImg}" alt="footer"></div>` : "";
      const title = "פרטי מחלקת בדק ושירות";
      const doc = `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>${esc(`${projectName || ""} - ${title}`)}</title><style>
@import url('https://fonts.googleapis.com/css2?family=Assistant:wght@400;500;600;700;800&family=Inter:wght@500;600;700&display=swap');
${printSheetCss({ landscape: false, accent: acc })}
body { font-family: 'Assistant', 'Inter', Arial, sans-serif; color: #17181c; direction: rtl; }
.hdr { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px; border-bottom: 2.5px solid #d5d9df; padding-bottom: 10px; margin-bottom: 12px; }
.hdr img { max-height: 44px; max-width: 140px; object-fit: contain; justify-self: start; }
.hdr img.clientLogo { justify-self: end; }
.ttlWrap { grid-column: 2; text-align: center; }
.ttlWrap .ttl { font-size: 19px; font-weight: 800; color: ${acc}; }
.ttlWrap .sub { font-size: 11px; font-weight: 600; color: ${acc}; margin-top: 3px; }
.pgSec { background: ${acc}; color: #fff; font-weight: 800; font-size: 12.5px; text-align: center; padding: 5px 8px; border-radius: 4px 4px 0 0; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
td { font-size: 10.5px; padding: 5px 8px; border-bottom: 1px solid #eceef1; vertical-align: top; word-break: break-word; text-align: right; }
tr.top td { padding: 14px 8px 12px; border-bottom: 0; }
.supTop { display: flex; flex-direction: column; align-items: center; gap: 8px; }
.supTop img { max-height: 70px; max-width: 220px; object-fit: contain; }
.supName { font-size: 20px; font-weight: 800; color: ${acc}; }
tr.grp td { background: #eef1f6; color: ${acc}; font-weight: 800; font-size: 11.5px; padding: 5px 8px; border-bottom: 1.5px solid ${acc}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
td.k { font-weight: 700; color: #3f434b; }
td.mk { direction: ltr; text-align: right; }
tr.war td { background: #f0f8f2; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
td.muted { color: #9aa3af; }
a { color: #17181c; text-decoration: none; }
</style></head><body><div id="src">
<div class="hdr">${logo}<div class="ttlWrap"><div class="ttl">${esc(projectName || "")}</div><div class="sub">${esc(title)}</div></div>${clientLogo}</div>
<table><colgroup><col style="width:30%"><col style="width:70%"></colgroup><tbody>${rows.join("")}</tbody></table>
${footBlock}</div><div id="pages"></div>${paginateJs ? paginateJs(printedStampText("he")) : ""}</body></html>`;
      const w = window.open("", "_blank");
      if (!w) return;
      w.document.open(); w.document.write(doc); w.document.close(); w.focus();
      if (whenPaged) whenPaged(w, 300); else setTimeout(() => { try { w.print(); } catch (e) {} }, 600);
    },
    serviceSheet(list) {
      const b = brand || {};
      const acc = accent || "#14265e";
      const rows = (list || []).map((s) => {
        const v = s.service || {};
        const tel = (x) => (x ? `<a href="tel:${esc(String(x).replace(/[^0-9+]/g, ""))}">${esc(x)}</a>` : "");
        return `<tr><td>${esc(s.name)}</td><td>${esc(s.product)}</td><td>${esc(v.name)}</td><td>${tel(v.phone)}</td><td>${tel(v.mobile)}</td><td>${v.email ? `<a href="mailto:${esc(v.email)}">${esc(v.email)}</a>` : ""}</td></tr>`;
      }).join("");
      const logo = b.logoUrl ? `<img src="${b.logoUrl}" alt="logo">` : "<span></span>";
      const clientLogo = b.clientLogoUrl ? `<img class="clientLogo" src="${b.clientLogoUrl}" alt="logo">` : "<span></span>";
      const footBlock = b.footerImg ? `<div class="footImg" id="footimg"><img src="${b.footerImg}" alt="footer"></div>` : "";
      const title = "פרטי מחלקת בדק ושירות";
      const doc = `<!doctype html><html dir="rtl" lang="he"><head><meta charset="utf-8"><title>${esc(`${projectName || ""} - ${title}`)}</title><style>
@import url('https://fonts.googleapis.com/css2?family=Assistant:wght@400;500;600;700;800&family=Inter:wght@500;600;700&display=swap');
${printSheetCss({ landscape: false, accent: acc })}
body { font-family: 'Assistant', 'Inter', Arial, sans-serif; color: #17181c; direction: rtl; }
.hdr { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 12px; border-bottom: 2.5px solid #d5d9df; padding-bottom: 10px; margin-bottom: 14px; }
.hdr img { max-height: 44px; max-width: 140px; object-fit: contain; justify-self: start; }
.hdr img.clientLogo { justify-self: end; }
.ttlWrap { grid-column: 2; text-align: center; }
.ttlWrap .ttl { font-size: 19px; font-weight: 800; color: ${acc}; }
.ttlWrap .sub { font-size: 11px; font-weight: 600; color: ${acc}; margin-top: 3px; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
td { font-size: 9px; padding: 5px 4px; border-bottom: 1px solid #f0f0f2; text-align: center; vertical-align: middle; word-break: break-word; }
tr.hd td { background: ${acc}; color: #fff; font-weight: 800; }
a { color: #17181c; text-decoration: none; }
</style></head><body><div id="src">
<div class="hdr">${logo}<div class="ttlWrap"><div class="ttl">${esc(projectName || "")}</div><div class="sub">${esc(title)}</div></div>${clientLogo}</div>
<table><colgroup><col style="width:18%"><col style="width:18%"><col style="width:17%"><col style="width:14%"><col style="width:14%"><col style="width:19%"></colgroup><tbody>
<tr class="hd"><td>ספק</td><td>מוצר / עבודה</td><td>שם איש קשר</td><td>טלפון</td><td>נייד</td><td>מייל</td></tr>${rows}</tbody></table>
${footBlock}</div><div id="pages"></div>${paginateJs ? paginateJs(printedStampText("he")) : ""}</body></html>`;
      const w = window.open("", "_blank");
      if (!w) return;
      w.document.open(); w.document.write(doc); w.document.close(); w.focus();
      if (whenPaged) whenPaged(w, 300); else setTimeout(() => { try { w.print(); } catch (e) {} }, 600);
    },
  };
}
