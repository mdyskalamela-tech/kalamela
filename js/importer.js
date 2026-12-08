// Reads one Centre's Excel entry form (MDYS Centre Entry Form) and checks it against
// the edition's rules. Works in the browser and in Node (for tests): the caller passes
// the SheetJS (XLSX) and JSZip libraries in.

import { eventDef, groupForDob } from "./compute.js";

/** Decode XML character entities in one pass, so "&amp;quot;" becomes the text "&quot;" and is not decoded twice. */
const XML_ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function unXml(s) {
  return String(s ?? "").replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (m, hex, dec, name) => {
    if (name) return XML_ENT[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

const s = v => (v == null ? "" : String(v).trim());

function pad(n) { return String(n).padStart(2, "0"); }
/** Excel cell value -> "YYYY-MM-DD" or "" */
export function toIsoDate(v, XLSX) {
  if (v == null || v === "") return "";
  if (typeof v === "number" && v > 1000 && v < 80000) {
    const d = XLSX.SSF.parse_date_code(v);
    return d ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : "";
  }
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  const t = s(v).replace(/\s*([-/.])\s*/g, "$1");   // "03 /07/ 2011" → "03/07/2011"
  let m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) { const [d, mo, y] = [+m[1], +m[2], +m[3]]; if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${pad(mo)}-${pad(d)}`; }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return t;
  return "";
}

// ---------------------------------------------------------------- pictures inside the workbook
function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([\w:]+)="([^"]*)"/g)) out[m[1]] = m[2];
  return out;
}
function parseRels(xml) {
  const map = {};
  for (const m of (xml || "").matchAll(/<Relationship\b[^>]*>/g)) { const a = attrs(m[0]); map[a.Id] = a.Target; }
  return map;
}
function resolve(base, target) {
  if (target.startsWith("/")) return target.slice(1);
  const parts = base.split("/"); parts.pop();
  for (const seg of target.split("/")) { if (seg === "..") parts.pop(); else if (seg !== ".") parts.push(seg); }
  return parts.join("/");
}
const relsPath = p => { const i = p.lastIndexOf("/"); return p.slice(0, i) + "/_rels/" + p.slice(i + 1) + ".rels"; };

/** Row heights of a sheet (in points). Rows are 0-based here. */
function rowLocator(sheetXml) {
  const def = Number(((sheetXml || "").match(/<sheetFormatPr\b[^>]*\bdefaultRowHeight="([\d.]+)"/) || [])[1]) || 15;
  const hts = new Map();
  for (const m of (sheetXml || "").matchAll(/<row\b[^>]*>/g)) { const a = attrs(m[0]); if (a.r && a.ht) hts.set(Number(a.r) - 1, Number(a.ht)); }
  const h = r => hts.get(r) ?? def;
  return {
    h,
  };
}

/**
 * Map "Sheet name|row" -> {data: Uint8Array, ext, extra?}. Handles floating pictures and Excel 365 "Place in Cell" pictures.
 * namedRows(sheetName) -> Set of row numbers that hold a person: used to settle which row a photo belongs to.
 */
export async function extractPictures(buf, JSZip, namedRows = () => null) {
  const out = new Map();
  let zip;
  try { zip = await JSZip.loadAsync(buf); } catch { return out; }
  const read = async p => (zip.file(p) ? zip.file(p).async("string") : null);
  const bin = async p => (zip.file(p) ? zip.file(p).async("uint8array") : null);
  const wb = await read("xl/workbook.xml"); if (!wb) return out;
  const wbRels = parseRels(await read("xl/_rels/workbook.xml.rels"));
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map(m => attrs(m[0]))
    .map(a => ({ name: unXml(a.name), path: resolve("xl/workbook.xml", wbRels[a["r:id"]] || "") }));

  // rich-value pictures
  let richImg = [], vmToRv = [], futToRv = [];
  const rd = await read("xl/richData/rdrichvalue.xml");
  if (rd) {
    const relList = [...((await read("xl/richData/richValueRel.xml")) || "").matchAll(/<rel\b[^>]*>/g)].map(m => attrs(m[0])["r:id"]);
    const rvRels = parseRels(await read("xl/richData/_rels/richValueRel.xml.rels"));
    richImg = [...rd.matchAll(/<rv\b[^>]*>([\s\S]*?)<\/rv>/g)].map(m => {
      const v = m[1].match(/<v[^>]*>([^<]*)<\/v>/); const idx = v ? Number(v[1]) : -1;
      const t = rvRels[relList[idx]]; return t ? resolve("xl/richData/richValueRel.xml", t) : null;
    });
    const md = (await read("xl/metadata.xml")) || "";
    const fut = md.match(/<futureMetadata\b[\s\S]*?<\/futureMetadata>/);
    if (fut) futToRv = [...fut[0].matchAll(/<bk>([\s\S]*?)<\/bk>/g)].map(b => { const r = b[1].match(/<(?:\w+:)?rvb\b[^>]*\bi="(\d+)"/); return r ? Number(r[1]) : null; });
    const vmd = md.match(/<valueMetadata\b[\s\S]*?<\/valueMetadata>/);
    if (vmd) vmToRv = [...vmd[0].matchAll(/<bk>([\s\S]*?)<\/bk>/g)].map(b => { const r = b[1].match(/<rc\b[^>]*v="(\d+)"/); return r ? futToRv[Number(r[1])] : null; });
  }

  for (const sh of sheets) {
    const xml = await read(sh.path); if (!xml) continue;
    // floating pictures
    const rels = parseRels(await read(relsPath(sh.path)));
    const rowAt = rowLocator(xml), pics = [];
    for (const t of Object.values(rels)) {
      if (!/drawings\/drawing/.test(t)) continue;
      const dPath = resolve(sh.path, t), dXml = await read(dPath); if (!dXml) continue;
      const dRels = parseRels(await read(relsPath(dPath)));
      for (const a of dXml.matchAll(/<(?:\w+:)?(twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[\s\S]*?<\/(?:\w+:)?\1>/g)) {
        const pos = tag => { const m = a[0].match(new RegExp(`<(?:\\w+:)?${tag}>[\\s\\S]*?<(?:\\w+:)?row>(\\d+)<\\/(?:\\w+:)?row>[\\s\\S]*?<(?:\\w+:)?rowOff>(-?\\d+)<\\/(?:\\w+:)?rowOff>`)); return m ? { row: +m[1], off: +m[2] } : null; };
        const from = pos("from"), to = pos("to");
        const emb = a[0].match(/:embed="([^"]+)"/);
        if (!from || !emb || !dRels[emb[1]]) continue;
        const media = resolve(dPath, dRels[emb[1]]), data = await bin(media);
        if (!data) continue;
        // the picture's height in points: its size, or the distance between its corners
        const cy = Number((a[0].match(/<(?:\w+:)?ext\b[^>]*\bcy="(\d+)"/) || [])[1]) / 12700;
        let ht = cy;
        if (!ht && to) { ht = to.off / 12700 - from.off / 12700; for (let r = from.row; r < to.row; r++) ht += rowAt.h(r); }
        pics.push({ row: from.row, off: Math.max(0, from.off) / 12700, ht: ht || 0, fits: to && to.row === from.row ? to.off / 12700 : 0, data, ext: media.split(".").pop().toLowerCase() });
      }
    }
    placePictures(out, sh.name, pics, rowAt, namedRows(sh.name));
    // pictures placed in cells
    if (richImg.length) {
      for (const c of xml.matchAll(/<c\b[^>]*\bvm="(\d+)"[^>]*>/g)) {
        const a = attrs(c[0]); const rv = vmToRv[Number(a.vm) - 1]; const img = rv == null ? null : richImg[rv];
        if (!img) continue;
        const row = Number(String(a.r).replace(/[A-Z]/g, "")); const key = `${sh.name}|${row}`;
        const data = await bin(img); if (data && !out.has(key)) out.set(key, { data, ext: img.split(".").pop().toLowerCase() });
      }
    }
  }
  return out;
}

/**
 * Which row each floating photo belongs to. A pasted photo's top-left corner is in the cell the Centre selected,
 * so it belongs to that row – unless its top edge sits in the bottom half of the row (nudged down a little):
 * then it may belong to the next row. Two safeguards, because Centres' files vary:
 *  - if the photos are much taller than the rows they sit in, the row heights saved in the file are not the ones
 *    the Centre saw (Google Sheets, phone apps and some exports do this): the rows are taken to be about one photo tall;
 *  - when the rows holding people are known, a photo goes to its own row first and moves to the next row only if
 *    that row holds a person who has no photo yet – it never takes another person's place.
 */
function placePictures(out, sheet, pics, rowAt, named) {
  if (!pics.length) return;
  const med = a => { const b = a.filter(x => x > 0).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
  const picHt = med(pics.map(p => p.ht)), unreliable = picHt > 1.5 * med(pics.map(p => rowAt.h(p.row)));
  // the row's real height: as saved, or at least as tall as a photo that ends inside it; when the saved heights are
  // too small for the photos, rows were really about one photo tall
  const fitsIn = new Map(); for (const p of pics) if (p.fits) fitsIn.set(p.row, Math.max(fitsIn.get(p.row) || 0, p.fits));
  const rowH = r => Math.max(rowAt.h(r), fitsIn.get(r) || 0, unreliable ? picHt : 0);
  const has = r => out.has(`${sheet}|${r}`), isNamed = r => !named || named.has(r);
  const put = (r, p) => {
    const key = `${sheet}|${r}`;
    if (out.has(key)) { const x = out.get(key); x.extra = (x.extra || 0) + 1; }   // two photos on one row: keep the first, report it
    else out.set(key, { data: p.data, ext: p.ext });
  };
  const own = [], nudged = [];
  for (const p of pics) (p.off > rowH(p.row) / 2 ? nudged : own).push(p);
  for (const p of own) {
    const r = p.row + 1;   // 1-based
    if (named && (!isNamed(r) || has(r)) && isNamed(r + 1) && !has(r + 1) && !isNamed(r)) put(r + 1, p);
    else put(r, p);
  }
  for (const p of nudged) {
    const r = p.row + 1;
    if (!named) { put(r + 1, p); continue; }
    if (isNamed(r + 1) && !has(r + 1)) put(r + 1, p);
    else if (isNamed(r) && !has(r)) put(r, p);
    else put(r + 1, p);   // nobody free nearby: leave it on the next row, as before
  }
}

// ---------------------------------------------------------------- the form itself
export const FORM_SHEETS = ["Centre Details", "Team Events", "Summary & Declaration", "Lists"];

/**
 * Parse and check one Centre form.
 * Returns {centre, people, entries, teams, issues, pictures} or throws an Error with a plain message.
 */
const PHOTO_EXT = /^(jpe?g|png|gif|webp|bmp)$/i;   // what the browser can turn into a photo thumbnail
/** The same photo next to two different names (or dates of birth) is usually one person written two ways, who would get two chest numbers. */
function samePhoto(people, iss) {
  const hash = b => { let h = 2166136261 >>> 0; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619) >>> 0; return `${b.length}:${h}`; };
  const by = new Map();
  for (const p of people.values()) if (p.photo && p.photo.data) { const k = hash(p.photo.data); if (!by.has(k)) by.set(k, []); by.get(k).push(p); }
  for (const ps of by.values()) if (ps.length > 1)
    iss("People", "", `${ps.map(p => `${p.name}${p.dob ? ` (${p.dob.split("-").reverse().join("-")})` : ""}`).join(" and ")} have the same photo – if this is one person, write the name and date of birth the same way everywhere, or they get ${ps.length} chest numbers`);
}   // what the browser can turn into a photo thumbnail
/** For each sheet, the rows that have text in the name column(s): where people (and so photos) are. */
const namedRowsOf = (wb, XLSX, cols) => name => {
  const ws = wb.Sheets[name]; if (!ws || !ws["!ref"]) return null;
  const R = XLSX.utils.decode_range(ws["!ref"]), set = new Set();
  for (let r = R.s.r; r <= R.e.r; r++) for (const c of cols) { const v = ws[c + (r + 1)]; if (v && String(v.v ?? "").trim()) { set.add(r + 1); break; } }
  return set;
};

export async function readCentreForm(buf, fileName, config, { XLSX, JSZip }) {
  const wb = XLSX.read(buf, { type: "array", cellDates: false });
  if (isSimpleForm(wb, config)) return readSimpleForm(wb, buf, fileName, config, { XLSX, JSZip });
  const groupSheets = (config.groups || []).map(g => g.label);
  const missing = [...FORM_SHEETS, ...groupSheets].filter(n => !wb.Sheets[n]);
  if (missing.length) throw new Error(`${fileName}: this is not a Kalamela Centre entry form for this year. Expected either the Centre registration form (sheets "Individuals ${(config.groups || [])[0]?.label || "Group I"}", "Individuals ${(config.groups || [])[1]?.label || "Group II"}", the team sheets and "Declaration") or the website's own entry form (missing sheets: ${missing.join(", ")}).`);
  const cell = (sh, ref) => { const c = wb.Sheets[sh][ref]; return c ? c.v : null; };
  const pictures = JSZip ? await extractPictures(buf, JSZip, namedRowsOf(wb, XLSX, ["B", "C"])) : new Map();

  const centreName = s(cell("Centre Details", "B5")) || fileName.replace(/\.xlsx$/i, "");
  const centre = {
    name: centreName, president: s(cell("Centre Details", "B6")), secretary: s(cell("Centre Details", "B7")),
    phone: s(cell("Centre Details", "B8")), email: s(cell("Centre Details", "B9")), sakhas: [], file: fileName,
  };
  for (let r = 13; r <= 42; r++) { const v = s(cell("Centre Details", "A" + r)); if (v) centre.sakhas.push(v); }

  const issues = [];
  const iss = (sheet, row, msg) => issues.push({ sheet, row: row || "", msg });
  const people = new Map();
  // the same person written with other capitals or punctuation ("RYAN C REJI", "Ryan C. Reji") is one person, as on the website
  const keyOf = (name, dob) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}|${dob}`;
  const person = (name, gender, dob, sakha, membership, phone, pic) => {
    const k = keyOf(name, dob);
    if (!people.has(k)) people.set(k, { key: k, name, gender, dob, sakha, membership, phone, group: groupForDob(config, dob), photo: null, ind: 0, team: 0 });
    const p = people.get(k);
    if (gender && p.gender && gender !== p.gender && !p.genderClash) { p.genderClash = true; }
    for (const [f, v] of [["gender", gender], ["sakha", sakha], ["membership", membership], ["phone", phone]]) if (v && !p[f]) p[f] = v;
    if (pic && !p.photo) p.photo = pic;
    return p;
  };

  // ---- individual events, one sheet per age group
  const entries = [];
  for (const g of config.groups || []) {
    const ws = wb.Sheets[g.label]; const range = XLSX.utils.decode_range(ws["!ref"] || "A1:A1");
    for (let r = 6; r <= range.e.r + 1; r++) {
      const ev = s(cell(g.label, "A" + r)), pos = s(cell(g.label, "B" + r)), name = s(cell(g.label, "C" + r));
      if (!ev || !name) continue;
      const rawDob = cell(g.label, "E" + r), dob = toIsoDate(rawDob, XLSX);
      const gender = s(cell(g.label, "D" + r)), sakha = s(cell(g.label, "F" + r)), mem = s(cell(g.label, "G" + r)), phone = s(cell(g.label, "H" + r)).replace(/\s/g, "");
      const p = person(name, gender, dob, sakha, mem, phone, pictures.get(`${g.label}|${r}`));
      const def = eventDef(config, ev), flags = [];
      if (!def || def.type !== "individual") flags.push(`"${ev}" is not an individual event in this year's rules`);
      if (!dob) flags.push("date of birth missing or not a valid date");
      else if (p.group === "none") flags.push("born outside every age group – not eligible");
      else if (p.group !== g.code) flags.push(`date of birth puts them in ${(config.groups.find(x => x.code === p.group) || {}).label || p.group}`);
      if (!sakha || !mem) flags.push("Sakha or membership no. missing");   // gender is set by hand on the website, so it isn't checked
      if (phone && !/^\d{10}$/.test(phone)) flags.push("WhatsApp no. must be 10 digits");
      if (sakha && centre.sakhas.length && !centre.sakhas.includes(sakha)) flags.push(`Sakha "${sakha}" is not on the Centre's Sakha list`);
      if (def && def.gender && def.gender !== "Any" && gender && gender !== def.gender) flags.push(`${ev} is for ${def.gender.toLowerCase()} participants only`);
      if (!["1st", "2nd"].includes(pos)) flags.push("place at Centre must be 1st or 2nd");
      if (entries.some(e => e.event === ev && e.group === g.code && e.pkey === p.key)) flags.push("same person in 1st and 2nd place");
      for (const f of flags) iss(g.label, r, `${name} – ${ev}: ${f}`);
      p.ind++;
      entries.push({ event: ev, group: g.code, pos, pkey: p.key, ok: flags.length === 0 });
    }
  }

  // ---- team events: box positions are recorded on the hidden Lists sheet
  const teams = [];
  for (let lr = 2; lr <= 40; lr++) {
    const ev = s(cell("Lists", "D" + lr)); if (!ev) continue;
    const pos = s(cell("Lists", "E" + lr)), h = Number(cell("Lists", "F" + lr)), f0 = Number(cell("Lists", "G" + lr)),
          f1 = Number(cell("Lists", "H" + lr)), mx = Number(cell("Lists", "I" + lr));
    const sakha = s(cell("Team Events", "B" + (h + 1))), notes = s(cell("Team Events", "E" + (h + 1)));
    const def = eventDef(config, ev), members = [], flags = [];
    for (let r = f0; r <= f1; r++) {
      const name = s(cell("Team Events", "B" + r)); if (!name) continue;
      const role = r > f0 + mx - 1 ? "Substitute" : "Member";
      const dob = toIsoDate(cell("Team Events", "D" + r), XLSX);
      const p = person(name, s(cell("Team Events", "C" + r)), dob, sakha, s(cell("Team Events", "E" + r)), "", pictures.get(`Team Events|${r}`));
      p.team++;
      if (!dob) flags.push(`${name}: date of birth missing`);
      else if (p.group === "none") flags.push(`${name}: born outside every age group – not eligible`);
      if (def && def.gender && def.gender !== "Any" && p.gender && p.gender !== def.gender) flags.push(`${name}: ${ev} is for ${def.gender.toLowerCase()} participants only`);
      if (members.some(m => m.pkey === p.key)) flags.push(`${name} listed twice`);
      members.push({ pkey: p.key, role });
    }
    if (!members.length && !sakha) continue;
    const reg = members.filter(m => m.role === "Member").length, subs = members.length - reg;
    if (!def || def.type !== "team") flags.push(`"${ev}" is not a team event in this year's rules`);
    if (!sakha) flags.push("Sakha not selected");
    if (def && (reg < def.teamMin || reg > def.teamMax)) flags.push(`${reg} members (allowed ${def.teamMin}–${def.teamMax})`);
    if (def && subs > (def.substitutes ?? 2)) flags.push(`${subs} substitutes (max ${def.substitutes ?? 2})`);
    if (def && def.needsSong && !notes) flags.push("song(s) not given for vetting");
    const first = teams.find(t => t.event === ev && t.pos === "1st");
    if (pos === "2nd" && first && sakha && first.sakha === sakha) flags.push(`${sakha} has both the 1st and 2nd place teams`);
    for (const f of flags) iss("Team Events", h, `${ev} (${pos}, ${sakha || "?"}): ${f}`);
    teams.push({ event: ev, pos, sakha, notes, members, ok: flags.length === 0 });
  }

  // ---- per-person checks
  const maxInd = Number(config.maxIndividualEvents ?? 4);
  for (const p of people.values()) {
    if (p.ind > maxInd) iss(p.group === "g1" ? "Group I" : "Group II", "", `${p.name}: ${p.ind} individual events (max ${maxInd})`);
    if (!p.photo) iss("Photos", "", `${p.name}: no photo found`);
    else if (!PHOTO_EXT.test(p.photo.ext)) iss("Photos", "", `${p.name}: the photo is a .${p.photo.ext} picture the website can't show – ask the Centre to paste it as a JPG or PNG`);
    if (p.genderClash) iss("People", "", `${p.name}: entered as male in one row and female in another – check the gender`);
  }
  samePhoto(people, iss);


  // ---- food from the summary sheet (cell positions are on the Lists sheet)
  const where = {};
  for (let r = 2; r <= 6; r++) { const k = s(cell("Lists", "K" + r)); if (k) where[k] = s(cell("Lists", "L" + r)); }
  const num = v => (typeof v === "number" ? v : 0);
  centre.food = { total: num(cell("Summary & Declaration", where.food_total || "B26")), dinner: num(cell("Summary & Declaration", where.dinner || "B28")) };

  return { centre, people: [...people.values()], entries, teams, issues };
}


// ================================================================ the Centre registration form (one sheet per age group and per team)
// Layout of "MDYS Kalamela 2026-27 Registration Form.xlsx", the form sent to Centres (based on last year's form):
//   "Individuals Group I" / "Individuals Group II": rows 6–55, two rows per event (1st place, then 2nd place);
//       A event (on the first row of each pair), B name, C Youth Registration Sr. No., D date of birth, E age, F photo,
//       G Centre, H parish (Sakha), I WhatsApp number
//   team sheets ("Group Song Team 1", "Tableau Team 2", "Mime 1"…): C4 event, C5 "Team 1"/"Team 2", C6 Centre, C7 parish;
//       members from row 9 (A = 1, 2, 3…; "11 (Substitute)" for substitutes), B name, C reg. no., D date of birth, F photo, G WhatsApp
//   "Declaration": C7 Centre, C8 number of Shakhas, C9 President, C10 Secretary, C11 Secretary's mobile / email,
//       C39 participants and C40 guests for food, C41 dinner (Pune, Gujarat, Goa)
// The form has no gender column: gender comes from the solo events (Male / Female) and Margamkali (girls only).

const indSheet = g => `Individuals ${g.label}`;
export function isSimpleForm(wb, config) {
  return !!wb.Sheets["Declaration"] && (config.groups || []).some(g => wb.Sheets[indSheet(g)]);
}

/** Event names as written on the form → this year's event names. Ignores capitals, dashes and brackets. */
const evKey = v => String(v || "").toLowerCase().replace(/[–—\-()]/g, " ").replace(/\s+/g, " ").trim();
const ALIASES = { "bible quiz": "quiz", "cartooning": "cartoon pencil", "cartoon": "cartoon pencil", "instrumental organ": "instrumental keyboard",
  "recitation malayalam": "poetry recitation malayalam", "recitation english": "poetry recitation english",
  "poetry writing malayalam": "poem writing malayalam", "poetry writing english": "poem writing english", "drama": "mime" };
function matchEvent(config, label) {
  const k = evKey(label), k2 = ALIASES[k] || k;
  const m = (config.events || []).find(e => evKey(e.name) === k2);
  if (m) return m;
  const solo = k2.match(/^solo (malayalam|english) (male|female)$/);
  return solo ? (config.events || []).find(e => evKey(e.name) === `solo ${solo[1]} ${solo[2]}`) || null : null;
}
const phoneOf = v => { let d = String(v ?? "").replace(/\D/g, ""); if (d.length === 12 && d.startsWith("91")) d = d.slice(2); if (d.length === 11 && d.startsWith("0")) d = d.slice(1); return d; };
const findRow = (ws, XLSX, re) => { const R = XLSX.utils.decode_range(ws["!ref"] || "A1:A1"); for (let r = 1; r <= R.e.r + 1; r++) { const c = ws["A" + r]; if (c && re.test(String(c.v))) return r; } return 0; };

/** "Anna Mathew (F)" → { name: "Anna Mathew", gender: "Female" }. Centres may add (M) / (F) after a name, as the form has no gender column. */
export function splitGender(raw) {
  raw = String(raw || "").replace(/\s*\(\s*sub(?:st?itute)?\.?\s*\)\s*/ig, " ").trim();   // "(sub)" written after a substitute's name is not part of the name
  const m = String(raw || "").match(/^(.*?)[\s,\-–]*\(\s*(m|f|male|female)\s*\)\s*$/i) || String(raw || "").match(/^(.*?)\s+[-–]\s*(m|f|male|female)\s*$/i);
  if (!m || !m[1].trim()) return { name: String(raw || "").trim(), gender: "" };
  return { name: m[1].trim().replace(/\s+/g, " "), gender: /^f/i.test(m[2]) ? "Female" : "Male" };
}

async function readSimpleForm(wb, buf, fileName, config, { XLSX, JSZip }) {
  const cell = (sh, ref) => { const w = wb.Sheets[sh]; const c = w && w[ref]; return c ? c.v : null; };
  const pictures = JSZip ? await extractPictures(buf, JSZip, namedRowsOf(wb, XLSX, ["B"])) : new Map();
  const D = "Declaration";
  const firstCentre = () => { for (const g of config.groups || []) for (let r = 6; r <= 55; r++) { const v = s(cell(indSheet(g), "G" + r)); if (v) return v; } return ""; };
  const centreName = s(cell(D, "C7")) || firstCentre() || fileName.replace(/\.xlsx$/i, "");
  const sakhaCount = Number(cell(D, "C8")) || 0;
  const centre = {
    name: centreName, president: s(cell(D, "C9")), secretary: s(cell(D, "C10")), phone: s(cell(D, "C11")), email: "",
    sakhas: [], sakhaCount, file: fileName, form: "registration",
  };
  const issues = [];
  const iss = (sheet, row, msg) => issues.push({ sheet, row: row || "", msg });
  if (!s(cell(D, "C7"))) iss(D, 7, "Name of Centre is empty on the Declaration sheet");
  if (!sakhaCount) iss(D, 8, "Total number of Shakhas is empty – needed for the Shakha Vihitham");

  const people = new Map();
  // the same person written with other capitals or punctuation ("RYAN C REJI", "Ryan C. Reji") is one person, as on the website
  const keyOf = (name, dob) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}|${dob}`;
  const person = (name, gender, dob, sakha, membership, phone, pic) => {
    const k = keyOf(name, dob);
    if (!people.has(k)) people.set(k, { key: k, name, gender: "", dob, sakha, membership, phone, group: groupForDob(config, dob), photo: null, ind: 0, team: 0 });
    const p = people.get(k);
    if (gender && p.gender && gender !== p.gender) p.genderClash = true;
    if (gender && !p.gender) p.gender = gender;
    for (const [f, v] of [["sakha", sakha], ["membership", membership], ["phone", phone]]) if (v && !p[f]) p[f] = v;
    if (pic && !p.photo) p.photo = pic;
    return p;
  };
  const addSakha = v => { if (v && !centre.sakhas.includes(v)) centre.sakhas.push(v); };

  // ---- individual events
  const entries = [];
  for (const g of config.groups || []) {
    const sh = indSheet(g); if (!wb.Sheets[sh]) { iss(sh, "", `sheet "${sh}" is missing`); continue; }
    let label = "", labelRow = 0;
    for (let r = 6; r <= 55; r++) {
      const a = s(cell(sh, "A" + r)); if (a) { label = a; labelRow = r; }
      const raw = s(cell(sh, "B" + r)); if (!raw) continue;
      const { name, gender: marked } = splitGender(raw);
      const def = matchEvent(config, label), ev = def ? def.name : label;
      const pos = r === labelRow ? "1st" : "2nd";
      const dob = toIsoDate(cell(sh, "D" + r), XLSX);
      const sakha = s(cell(sh, "H" + r)), mem = s(cell(sh, "C" + r)), phone = phoneOf(cell(sh, "I" + r));
      const gender = def && def.gender && def.gender !== "Any" ? def.gender : marked;
      const p = person(name, gender, dob, sakha, mem, phone, pictures.get(`${sh}|${r}`));
      if (marked && def && def.gender && def.gender !== "Any" && marked !== def.gender) iss(sh, r, `${name}: marked (${marked[0]}) but entered in ${def.name}`);
      addSakha(sakha);
      const flags = [];
      if (!label) flags.push("no event on this row");
      else if (!def || def.type !== "individual") flags.push(`"${label}" is not an individual event in this year's rules`);
      if (!dob) flags.push(cell(sh, "D" + r) == null || cell(sh, "D" + r) === "" ? "date of birth missing" : `date of birth "${s(cell(sh, "D" + r))}" is not a valid date (DD/MM/YYYY)`);
      else if (p.group === "none") flags.push("born outside every age group – not eligible");
      else if (p.group !== g.code) flags.push(`date of birth puts them in ${(config.groups.find(x => x.code === p.group) || {}).label || p.group}, not ${g.label}`);
      if (!mem) flags.push("Youth Registration Sr. No. missing");
      if (!sakha) flags.push("parish name missing");
      if (phone && phone.length !== 10) flags.push("WhatsApp no. must be 10 digits");
      if (entries.some(e => e.event === ev && e.group === g.code && e.pkey === p.key)) flags.push("same person in 1st and 2nd place");
      for (const f of flags) iss(sh, r, `${name} – ${label || "?"}: ${f}`);
      p.ind++;
      entries.push({ event: ev, group: g.code, pos, pkey: p.key, ok: flags.length === 0 });
    }
  }

  // ---- team events: one sheet per team
  const teams = [];
  for (const sh of wb.SheetNames) {
    if (sh === D || sh === "Lists" || (config.groups || []).some(g => sh === indSheet(g))) continue;
    const label = s(cell(sh, "C4")); if (!label) continue;
    const def = matchEvent(config, label), ev = def ? def.name : label;
    const teamNo = s(cell(sh, "C5")), pos = /2/.test(teamNo) ? "2nd" : "1st";
    const sakha = s(cell(sh, "C7"));
    const ws = wb.Sheets[sh], end = findRow(ws, XLSX, /^Name of President/i) || 40;
    const members = [], flags = [];
    for (let r = 9; r < end; r++) {
      const raw = s(cell(sh, "B" + r)); if (!raw || /^name$/i.test(raw)) continue;
      const { name, gender: marked } = splitGender(raw);
      const a = s(cell(sh, "A" + r)), role = /subst/i.test(a) ? "Substitute" : "Member";
      const dob = toIsoDate(cell(sh, "D" + r), XLSX);
      const gender = def && def.gender && def.gender !== "Any" ? def.gender : marked;
      if (marked && def && def.gender && def.gender !== "Any" && marked !== def.gender) flags.push(`${name}: marked (${marked[0]}) but ${def.name} is for ${def.gender.toLowerCase()} participants only`);
      const p = person(name, gender, dob, sakha, s(cell(sh, "C" + r)), phoneOf(cell(sh, "G" + r)), pictures.get(`${sh}|${r}`));
      p.team++;
      if (!dob) flags.push(`${name}: date of birth missing or not a valid date`);
      else if (p.group === "none") flags.push(`${name}: born outside every age group – not eligible`);
      if (members.some(m => m.pkey === p.key)) flags.push(`${name} listed twice`);
      members.push({ pkey: p.key, role });
    }
    if (!members.length) continue;
    addSakha(sakha);
    const reg = members.filter(m => m.role === "Member").length, subs = members.length - reg;
    if (!def || def.type !== "team") flags.push(`"${label}" is not a team event in this year's rules`);
    if (!sakha) flags.push("parish name (C7) is empty");
    if (def && (reg < def.teamMin || reg > def.teamMax)) flags.push(`${reg} members (allowed ${def.teamMin}–${def.teamMax})`);
    if (def && subs > (def.substitutes ?? 2)) flags.push(`${subs} substitutes (max ${def.substitutes ?? 2})`);
    const other = teams.find(t => t.event === ev && t.pos !== pos);
    if (other && sakha && other.sakha.toLowerCase() === sakha.toLowerCase()) flags.push(`${sakha} has both teams in ${ev} – only one team per Shakha`);
    if (teams.some(t => t.event === ev && t.pos === pos)) flags.push(`two sheets for ${ev} ${teamNo}`);
    for (const f of flags) iss(sh, "", `${ev} (${teamNo || pos}, ${sakha || "?"}): ${f}`);
    teams.push({ event: ev, pos, sakha, notes: "", members, ok: flags.length === 0 });
  }

  // ---- per-person checks
  const maxInd = Number(config.maxIndividualEvents ?? 4);
  for (const p of people.values()) {
    if (p.ind > maxInd) iss(p.group === "g1" ? indSheet(config.groups[0]) : indSheet(config.groups[1] || config.groups[0]), "", `${p.name}: ${p.ind} individual events (max ${maxInd})`);
    if (!p.photo) iss("Photos", "", `${p.name}: no photo found`);
    else if (!PHOTO_EXT.test(p.photo.ext)) iss("Photos", "", `${p.name}: the photo is a .${p.photo.ext} picture the website can't show – ask the Centre to paste it as a JPG or PNG`);
    else if (p.photo.extra) iss("Photos", "", `${p.name}: ${p.photo.extra + 1} photos on the same row – check that the right photo is next to their name`);
    if (p.genderClash) iss("People", "", `${p.name}: in both male and female events – check`);
  }
  // A missing gender is not an issue: the form has no gender column, and gender is set by hand under Entries → Participants.
  samePhoto(people, iss);

  // ---- food
  const num = v => (typeof v === "number" ? v : Number(v) || 0);
  centre.food = { total: num(cell(D, "C39")) + num(cell(D, "C40")), participants: num(cell(D, "C39")), guests: num(cell(D, "C40")), dinner: num(cell(D, "C41")) };
  // ---- the totals the form itself shows (Declaration, column E), to compare with the website's own count
  const formFees = {};
  for (let r = 25; r <= 60; r++) {
    const label = s(cell(D, "B" + r)), amt = cell(D, "E" + r);
    if (/^total registration/i.test(label) && amt !== "" && amt != null) formFees.reg = num(amt);
    if (/^total food/i.test(label) && amt !== "" && amt != null) formFees.food = num(amt);
  }
  if (Object.keys(formFees).length) centre.formFees = formFees;

  return { centre, people: [...people.values()], entries, teams, issues };
}
