// Printable / downloadable lists handed out before the day:
//  • Centre secretaries: one Centre's participants with chest numbers and events, and its teams with team chest numbers.
//  • Stage managers: every event (by stage, in running order) with its entries.
// Pure data functions (centreListData, stageSections) are separate from the PDF/Excel writers so they can be tested.

import { downloadXlsx } from "./util.js";
import { SITE_NAME, ORG_NAME } from "./config.js";

const byChest = (a, b) => (Number(a.chest) || 99999) - (Number(b.chest) || 99999) || String(a.name || "").localeCompare(String(b.name || ""));
const safe = s => String(s || "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** One Centre's list (cid = its document id). teamNoOf(centreName, sakha) → team chest number or "". */
export function centreListData(cid, c, participants, teamNoOf, gl, eventOrder = () => 0) {
  const mine = [...participants.values()].filter(p => p.centreId === cid || (!p.centreId && p.centre === c.name));
  const ent = new Map();   // pid → individual events
  for (const e of c.entries || []) { if (!ent.has(e.pid)) ent.set(e.pid, []); ent.get(e.pid).push(e.event); }
  const teams = (c.teams || []).map(t => ({
    event: t.event, sakha: t.sakha || "", no: t.sakha ? String(teamNoOf(c.name, t.sakha) || "") : "",
    members: (t.members || []).map(m => { const p = participants.get(m.pid) || {}; return { pid: m.pid, chest: p.chest || "", name: p.name || "?", sub: m.role === "Substitute" }; }),
  })).sort((a, b) => eventOrder(a.event) - eventOrder(b.event) || String(a.event).localeCompare(String(b.event)) || a.sakha.localeCompare(b.sakha));
  const tOf = new Map();   // pid → team events with team number
  for (const t of teams) for (const m of t.members) {
    if (!tOf.has(m.pid)) tOf.set(m.pid, []);
    tOf.get(m.pid).push(`${t.event}${t.no ? ` (team ${t.no})` : ""}${m.sub ? " – sub" : ""}`);
  }
  const people = mine.map(p => ({
    chest: p.chest || "", name: p.name || "", group: gl(p.group) || "", sakha: p.sakha || "",
    events: (ent.get(p.pid) || []).sort((a, b) => eventOrder(a) - eventOrder(b)), teams: tOf.get(p.pid) || [],
  })).sort(byChest);
  return { centre: c.name, people, teams, noChest: people.filter(p => !p.chest).length, noTeamNo: teams.filter(t => !t.no).length };
}

/** Event lists grouped by stage in running order (unscheduled ones last). stageId "" = every stage. */
export function stageSections(S, stageId = "") {
  const plan = S.plan || {}, items = plan.items || {}, stages = plan.stages || [];
  const lists = [...S.lists.values()].filter(L => (L.entries || []).length);
  const sections = [];
  for (const s of stages) {
    if (stageId && s.id !== stageId) continue;
    const evs = lists.filter(L => items[L.key]?.stage === s.id)
      .sort((a, b) => (items[a.key].order || 0) - (items[b.key].order || 0) || String(items[a.key].start || "").localeCompare(String(items[b.key].start || "")));
    if (evs.length) sections.push({ stage: s.name, lists: evs.map((L, i) => ({ L, no: i + 1, start: items[L.key].start || "" })) });
  }
  if (!stageId) {
    const rest = lists.filter(L => !stages.some(s => s.id === items[L.key]?.stage))
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.key).localeCompare(String(b.key)));
    if (rest.length) sections.push({ stage: stages.length ? "Not on a stage yet" : "", lists: rest.map(L => ({ L, no: 0, start: "" })) });
  }
  for (const sec of sections) for (const x of sec.lists)
    x.rows = [...x.L.entries].sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  return sections;
}

// ---------------------------------------------------------------- Excel
export function centreListsXlsx(lists, fileName) {
  downloadXlsx(fileName, lists.map(d => ({
    name: d.centre,
    rows: [[`${d.centre} – participants and chest numbers`], [],
      ["Chest", "Name", "Group", "Sakha", "Events", "Team events"],
      ...d.people.map(p => [p.chest, p.name, p.group, p.sakha, p.events.join(", "), p.teams.join(", ")]),
      ...(d.teams.length ? [[], ["Team entries"], ["Event", "Team chest no.", "Sakha", "Members"],
        ...d.teams.map(t => [t.event, t.no || "not drawn yet", t.sakha || "(no Sakha)", t.members.map(m => `${m.chest ? m.chest + " " : ""}${m.name}${m.sub ? " (sub)" : ""}`).join(", ")])] : []),
    ],
  })));
}

export function stageListsXlsx(sections, gl, fileName) {
  const rows = [["Stage", "#", "Planned start", "Event", "Group", "Chest / Team", "Name", "Sakha", "Centre", "Gender / Members"]];
  for (const sec of sections) for (const x of sec.lists) {
    const team = x.L.grp === "op";
    for (const r of x.rows) rows.push([sec.stage, x.no || "", x.start, x.L.ev, gl(x.L.grp), r.id, r.name, r.sakha, r.centre,
      team ? (r.members || []).map(m => `${m.chest ? m.chest + " " : ""}${m.name}${m.role === "Substitute" ? " (sub)" : ""}`).join(", ") : r.gender]);
  }
  downloadXlsx(fileName, [{ name: "All events", rows }]);
}

// ---------------------------------------------------------------- PDF
const C = { maroon: [166, 9, 52], ink: [31, 26, 29], muted: [95, 88, 92], line: [207, 198, 203], band: [244, 239, 241] };
const PW = 210, PH = 297, M = 12;

function newDoc(title) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.setProperties({ title, author: ORG_NAME });
  return doc;
}
/** Page header (Kalamela name + document title) and returns the y to start at. */
function pageTop(doc, meta, title) {
  doc.setFillColor(...C.maroon); doc.rect(0, 0, PW, 3, "F");
  doc.setTextColor(...C.maroon); doc.setFont("helvetica", "bold"); doc.setFontSize(9);
  const yr = String(meta.year || ""); doc.text((yr.toLowerCase().includes(SITE_NAME.toLowerCase()) ? yr : `${SITE_NAME} ${yr}`).trim().toUpperCase(), M, 10);
  doc.setTextColor(...C.muted); doc.setFont("helvetica", "normal"); doc.setFontSize(8);
  doc.text([meta.when, meta.venue].filter(Boolean).join("  ·  "), PW - M, 10, { align: "right" });
  doc.setTextColor(...C.ink); doc.setFont("helvetica", "bold"); doc.setFontSize(14);
  doc.text(title, M, 18);
  return 23;
}
function pageNumbers(doc, note) {
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setTextColor(...C.muted); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5);
    doc.text(note, M, PH - 6); doc.text(`Page ${i} of ${n}`, PW - M, PH - 6, { align: "right" });
  }
}
/** Draws a table, continuing on new pages (header repeated). cols: [{h, w, align?, bold?}]. onPage() redraws the page top. */
function table(doc, y, cols, rows, onPage, { size = 8.6 } = {}) {
  const lh = size * 0.42, pad = 1.6, bottom = PH - 14;
  const head = () => {
    doc.setFillColor(...C.band); doc.rect(M, y, PW - 2 * M, lh + 2 * pad, "F");
    doc.setTextColor(...C.muted); doc.setFont("helvetica", "bold"); doc.setFontSize(size - 1);
    let x = M; for (const c of cols) { doc.text(c.h, c.align === "center" ? x + c.w / 2 : x + pad, y + pad + lh * 0.8, { align: c.align === "center" ? "center" : "left" }); x += c.w; }
    y += lh + 2 * pad;
  };
  head();
  for (const row of rows) {
    doc.setFontSize(size);
    const cells = cols.map((c, i) => doc.splitTextToSize(String(row[i] ?? ""), c.w - 2 * pad));
    const h = Math.max(...cells.map(l => l.length)) * lh + 2 * pad;
    if (y + h > bottom) { doc.addPage(); y = onPage(); head(); doc.setFontSize(size); }
    let x = M;
    cols.forEach((c, i) => {
      doc.setFont("helvetica", c.bold ? "bold" : "normal"); doc.setTextColor(...C.ink);
      if (c.box) { doc.setDrawColor(...C.muted); doc.rect(x + c.w / 2 - 2, y + pad - 0.3, 4, 4); }
      else doc.text(cells[i], c.align === "center" ? x + c.w / 2 : x + pad, y + pad + lh * 0.8, { align: c.align === "center" ? "center" : "left" });
      x += c.w;
    });
    doc.setDrawColor(...C.line); doc.setLineWidth(0.2); doc.line(M, y + h, PW - M, y + h);
    y += h;
  }
  return y;
}

/** One or more Centres, each starting on a new page. */
export function centreListsPdf(lists, meta, fileName) {
  const doc = newDoc(`${SITE_NAME} ${meta.year} – Centre lists`);
  lists.forEach((d, i) => {
    if (i) doc.addPage();
    const top = () => pageTop(doc, meta, d.centre);
    let y = top();
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...C.muted);
    doc.text(`${d.people.length} participant${d.people.length === 1 ? "" : "s"} · ${d.teams.length} team entr${d.teams.length === 1 ? "y" : "ies"}. Team events use the Sakha's team chest number, drawn by lot.`, M, y); y += 5;
    y = table(doc, y, [{ h: "Chest", w: 13, bold: true }, { h: "Name", w: 40 }, { h: "Group", w: 15 }, { h: "Sakha", w: 38 }, { h: "Events", w: 42 }, { h: "Team events", w: PW - 2 * M - 148 }],
      d.people.map(p => [p.chest || "—", p.name, p.group, p.sakha, p.events.join("\n"), p.teams.join("\n")]), top);
    if (d.teams.length) {
      if (y + 22 > PH - 14) { doc.addPage(); y = top(); } else y += 6;
      doc.setTextColor(...C.ink); doc.setFont("helvetica", "bold"); doc.setFontSize(11); doc.text("Team entries", M, y); y += 3;
      y = table(doc, y, [{ h: "Event", w: 44 }, { h: "Team no.", w: 17, bold: true, align: "center" }, { h: "Sakha", w: 36 }, { h: "Members (chest no. and name)", w: PW - 2 * M - 97 }],
        d.teams.map(t => [t.event, t.no || "—", t.sakha || "(no Sakha)", t.members.map(m => `${m.chest ? m.chest + " " : ""}${m.name}${m.sub ? " (sub)" : ""}`).join(", ")]), top);
    }
  });
  pageNumbers(doc, `Printed ${new Date().toLocaleDateString("en-GB")}`);
  doc.save(fileName);
}

/** Stage manager lists: each stage starts on a new page; events in running order, with a Present box. */
export function stageListsPdf(sections, meta, gl, fileName) {
  const doc = newDoc(`${SITE_NAME} ${meta.year} – stage manager lists`);
  sections.forEach((sec, si) => {
    if (si) doc.addPage();
    const title = sec.stage ? `Stage manager list – ${sec.stage}` : "Stage manager list";
    const top = () => pageTop(doc, meta, title);
    let y = top() + 3, first = true;
    for (const x of sec.lists) {
      const team = x.L.grp === "op";
      // keep the event's title, the table header and its first rows together
      if (y + 36 > PH - 14) { doc.addPage(); y = top() + 3; } else if (!first) y += 6;
      first = false;
      doc.setTextColor(...C.ink); doc.setFont("helvetica", "bold"); doc.setFontSize(11);
      doc.text(`${x.no ? x.no + ". " : ""}${x.L.ev}${team ? "" : " · " + gl(x.L.grp)}`, M, y);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...C.muted);
      doc.text([x.start && `Planned ${x.start}`, `${x.rows.length} entr${x.rows.length === 1 ? "y" : "ies"}`].filter(Boolean).join("  ·  "), PW - M, y, { align: "right" });
      y += 2.5;
      const head = () => { const t = top(); doc.setTextColor(...C.muted); doc.setFont("helvetica", "italic"); doc.setFontSize(8.5); doc.text(`${x.L.ev}${team ? "" : " · " + gl(x.L.grp)} (continued)`, M, t); return t + 2.5; };
      y = team
        ? table(doc, y, [{ h: "#", w: 8, align: "center" }, { h: "Team no.", w: 16, bold: true, align: "center" }, { h: "Sakha", w: 34 }, { h: "Centre", w: 26 }, { h: "Members (chest no. and name)", w: PW - 2 * M - 100 }, { h: "Present", w: 16, box: true, align: "center" }],
            x.rows.map((r, i) => [i + 1, r.id, r.sakha, r.centre, (r.members || []).map(m => `${m.chest ? m.chest + " " : ""}${m.name}${m.role === "Substitute" ? " (sub)" : ""}`).join(", "), ""]), head)
        : table(doc, y, [{ h: "#", w: 8, align: "center" }, { h: "Chest", w: 16, bold: true, align: "center" }, { h: "Name", w: 50 }, { h: "Sakha", w: 40 }, { h: "Centre", w: PW - 2 * M - 160 }, { h: "Present", w: 16, box: true, align: "center" }, { h: "Remarks", w: 30 }],
            x.rows.map((r, i) => [i + 1, r.id, r.name, r.sakha, r.centre, "", ""]), head);
    }
  });
  pageNumbers(doc, `Printed ${new Date().toLocaleDateString("en-GB")}`);
  doc.save(fileName);
}

export const fileSafe = safe;
