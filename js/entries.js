// Edit a Centre's entries on the website (Centre forms → Edit entries), for admins and the chief tabulator.
// The saved Centre and its participants are loaded into the same shape the Excel importer produces, edited here,
// checked with the same rules as an upload, and saved exactly like uploading that Centre's form again:
// chest numbers stay (also when a name or date of birth is corrected), photos stay unless replaced.
// After saving, build the event lists again (Centre forms → step 3).

import { $, $$, esc, toast, confirmBox, makeThumb, fmtDate } from "./util.js";
import { eventDef, groupForDob } from "./compute.js";

const PLACES = ["1st", "2nd"];
const norm = s => String(s ?? "").replace(/\s+/g, " ").trim();
const nameKey = (name, dob) => `${norm(name).toLowerCase()}|${dob || ""}`;
const NON_CENTRE = ["entries", "teams", "issues", "counts", "importedAt", "importedBy"];

/** The saved Centre record + its participants → { centre, people, entries, teams } (people keyed by participant id). */
export function fromSaved(cid, c, participants) {
  const centre = Object.fromEntries(Object.entries(c).filter(([k]) => !NON_CENTRE.includes(k) && !k.startsWith("__")));
  centre.sakhas = [...(c.sakhas || [])];
  const people = [...participants.entries()].filter(([, p]) => p.centreId === cid)
    .map(([pid, p]) => ({ key: pid, oldPid: pid, name: p.name || "", gender: p.gender || "", dob: p.dob || "", sakha: p.sakha || "",
      membership: p.membership || "", phone: p.phone || "", photoUrl: p.photo || "", photo: null, chest: p.chest || "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const known = new Set(people.map(p => p.key));
  // an entry pointing at a participant that no longer exists is kept, so the check can point it out
  const entries = (c.entries || []).map(e => ({ event: e.event || "", group: e.group || "", pos: e.pos || "1st", pkey: known.has(e.pid) ? e.pid : "" }));
  const teams = (c.teams || []).map(t => ({ event: t.event || "", pos: t.pos || "1st", sakha: t.sakha || "", notes: t.notes || "",
    members: (t.members || []).map(m => ({ pkey: known.has(m.pid) ? m.pid : "", role: m.role === "Substitute" ? "Substitute" : "Member" })) }));
  return { centre, people, entries, teams };
}

/**
 * The same checks as an upload. Returns issues: { sheet, row, msg, block, at } where `block` means it can't be saved like this,
 * and `at` points at the row in the editor ("p3", "e5", "t2").
 */
export function checkCentre(r, config) {
  const out = [], add = (sheet, msg, at, block = false) => out.push({ sheet, row: "", msg, block, at });
  const byKey = new Map(r.people.map(p => [p.key, p]));
  const gLabel = code => (config.groups || []).find(g => g.code === code)?.label || code;
  const maxInd = Number(config.maxIndividualEvents ?? 4);
  const seen = new Map();
  r.people.forEach((p, i) => {
    const at = "p" + i, nm = norm(p.name) || "(no name)";
    if (!norm(p.name)) add("People", `Person ${i + 1} has no name`, at, true);
    const k = nameKey(p.name, p.dob);
    if (norm(p.name) && seen.has(k)) add("People", `${nm} is listed twice with the same date of birth – remove one or correct it`, at, true);
    seen.set(k, i);
    const grp = groupForDob(config, p.dob);
    if (!p.dob) add("People", `${nm}: date of birth missing`, at);
    else if (grp === "none") add("People", `${nm}: born outside every age group – not eligible`, at);
    if (p.phone && !/^\d{10}$/.test(String(p.phone).replace(/\s/g, ""))) add("People", `${nm}: WhatsApp no. must be 10 digits`, at);
    if (p.sakha && (r.centre.sakhas || []).length && !r.centre.sakhas.some(x => nkey(x) === nkey(p.sakha))) add("People", `${nm}: Sakha "${p.sakha}" is not on the Centre's Sakha list`, at);
    const n = r.entries.filter(e => e.pkey === p.key).length;
    if (n > maxInd) add("People", `${nm}: ${n} individual events (max ${maxInd})`, at);
    if (!p.photo && !p.photoUrl) add("Photos", `${nm}: no photo`, at);
  });
  r.entries.forEach((e, i) => {
    const at = "e" + i, p = byKey.get(e.pkey), def = eventDef(config, e.event), who = p ? norm(p.name) : "?";
    if (!e.event) return add("Entries", `Entry ${i + 1}: choose the event`, at, true);
    if (!p) return add("Entries", `${e.event} (${e.pos}): choose who takes part`, at, true);
    const grp = groupForDob(config, p.dob), sheet = gLabel(grp === "g1" || grp === "g2" ? grp : e.group) || "Entries";
    if (!def || def.type !== "individual") add(sheet, `${who} – ${e.event}: not an individual event in this year's rules`, at);
    if (def && def.gender && def.gender !== "Any" && p.gender && p.gender !== def.gender) add(sheet, `${who} – ${e.event}: for ${def.gender.toLowerCase()} participants only`, at);
    if (!PLACES.includes(e.pos)) add(sheet, `${who} – ${e.event}: place at Centre must be 1st or 2nd`, at);
    if (r.entries.some((x, j) => j < i && x.event === e.event && x.pkey === e.pkey)) add(sheet, `${who} – ${e.event}: entered twice`, at);
    const g = entryGroup(config, e, p);
    if (r.entries.some((x, j) => j < i && x.event === e.event && x.pos === e.pos && entryGroup(config, x, byKey.get(x.pkey)) === g))
      add(sheet, `${e.event} (${gLabel(g)}): two entries in ${e.pos} place`, at);
  });
  r.teams.forEach((t, i) => {
    const at = "t" + i, def = eventDef(config, t.event), label = `${t.event || "Team " + (i + 1)} (${t.pos}, ${t.sakha || "?"})`;
    if (!t.event) return add("Team Events", `Team ${i + 1}: choose the event`, at, true);
    if (!def || def.type !== "team") add("Team Events", `${label}: not a team event in this year's rules`, at);
    if (!t.sakha) add("Team Events", `${label}: Sakha not chosen`, at);
    const keys = [];
    for (const m of t.members) {
      const p = byKey.get(m.pkey);
      if (!p) { add("Team Events", `${label}: a member row has nobody chosen`, at, true); continue; }
      if (keys.includes(m.pkey)) add("Team Events", `${label}: ${norm(p.name)} listed twice`, at);
      keys.push(m.pkey);
      if (!p.dob) add("Team Events", `${label}: ${norm(p.name)} has no date of birth`, at);
      else if (groupForDob(config, p.dob) === "none") add("Team Events", `${label}: ${norm(p.name)} is born outside every age group – not eligible`, at);
      if (def && def.gender && def.gender !== "Any" && p.gender && p.gender !== def.gender) add("Team Events", `${label}: ${norm(p.name)} – for ${def.gender.toLowerCase()} participants only`, at);
    }
    const reg = t.members.filter(m => m.role !== "Substitute").length, subs = t.members.length - reg;
    if (def && (reg < def.teamMin || reg > def.teamMax)) add("Team Events", `${label}: ${reg} members (allowed ${def.teamMin}–${def.teamMax})`, at);
    if (def && subs > (def.substitutes ?? 2)) add("Team Events", `${label}: ${subs} substitutes (max ${def.substitutes ?? 2})`, at);
    if (def && def.needsSong && !norm(t.notes)) add("Team Events", `${label}: song(s) not given for vetting`, at);
    if (!PLACES.includes(t.pos)) add("Team Events", `${label}: place at Centre must be 1st or 2nd`, at);
    if (r.teams.some((x, j) => j < i && x.event === t.event && x.pos === t.pos)) add("Team Events", `${label}: two teams in ${t.pos} place`, at);
    if (t.sakha && r.teams.some((x, j) => j !== i && x.event === t.event && x.sakha === t.sakha && x.pos !== t.pos && t.pos === "2nd"))
      add("Team Events", `${label}: ${t.sakha} has both the 1st and 2nd place teams`, at);
  });
  return out;
}
/** An individual entry's age group: the participant's group from their date of birth, else what was saved. */
function entryGroup(config, e, p) {
  const g = p ? groupForDob(config, p.dob) : "";
  return g && g !== "none" ? g : e.group;
}

/** The edited Centre → the importer's shape, ready for centreDocs (admin.js) and importCentre (db.js). */
export function toImport(r, config, issues) {
  const people = r.people.map(p => ({ key: p.key, oldPid: p.oldPid || "", name: norm(p.name), gender: p.gender || "", dob: p.dob || "",
    sakha: norm(p.sakha), membership: norm(p.membership), phone: String(p.phone || "").replace(/\s/g, ""), group: groupForDob(config, p.dob),
    photo: p.photo || null, keepGender: true }));
  const byKey = new Map(r.people.map(p => [p.key, p]));
  const entries = r.entries.map(e => ({ event: e.event, group: entryGroup(config, e, byKey.get(e.pkey)), pos: e.pos, pkey: e.pkey }));
  const teams = r.teams.map(t => ({ event: t.event, pos: t.pos, sakha: norm(t.sakha), notes: norm(t.notes), members: t.members.map(m => ({ pkey: m.pkey, role: m.role })) }));
  const centre = { ...r.centre, sakhas: (r.centre.sakhas || []).map(norm).filter(Boolean), editedOnSite: true };
  return { centre, people, entries, teams, issues: issues.map(({ sheet, row, msg }) => ({ sheet, row, msg })) };
}

// ================================================================ the editor
// One edit at a time, kept while moving between screens until saved or discarded:
//   by Centre: { mode: "centre", cid, r, dirty, filter }   ·   by event: { mode: "event", rs: Map(cid → r), changed: Set(cid), key }
let E = null;
export const editingCentre = () => E && { mode: E.mode, cid: E.cid, ed: E.ed };
const leaveGuard = () => { window.onbeforeunload = () => (E && (E.dirty || E.changed?.size) ? "You have unsaved changes to Centres' entries." : undefined); };
export function startEdit(cid, ctx) {
  const c = ctx.S.centres.get(cid); if (!c || !ctx.S.loaded.participants) return;
  E = { mode: "centre", cid, ed: ctx.S.ed, r: fromSaved(cid, c, ctx.S.participants), stamp: fingerprint(ctx.S, cid), dirty: false, filter: "", seq: 0 };
  leaveGuard();
}
export function stopEdit() { E = null; window.onbeforeunload = null; }

/** What a Centre looks like in the database now (its form and its people, chest numbers aside). If it differs at save time, someone else changed it. */
function fingerprint(S, cid) {
  const c = S.centres.get(cid); if (!c) return "";
  return fpOf(c, [...S.participants.values()].filter(p => p.centreId === cid));
}
// key order doesn't matter (the database may return fields in another order than they were written)
const stable = v => Array.isArray(v) ? `[${v.map(stable).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",")}}` : JSON.stringify(v ?? null);
function fpOf(c, ppl) {
  const people = ppl.slice().sort((a, b) => a.pid.localeCompare(b.pid)).map(p => [p.pid, p.name, p.gender, p.dob, p.sakha, p.membership, p.phone, (p.photo || "").length]);
  return stable([c.name, c.sakhas, c.sakhaCount, c.president, c.secretary, c.phone, c.food, c.entries, c.teams, people]);
}
/** Save one edited Centre exactly like an upload of its form. */
async function saveOne(ctx, cid, r, stamp, config) {
  const { S, D } = ctx;
  if (!S.centres.has(cid)) throw new Error(`${r.centre.name} was removed by someone else, so your changes to it can't be saved.`);
  if (fingerprint(S, cid) !== stamp) throw new Error(`${r.centre.name} was changed by someone else after you opened it (a new upload, an edit or a gender set on Participants). Close this screen without saving and open it again.`);
  const imp = toImport(r, config, checkCentre(r, config));
  const { cid: cid2, centreDoc, participants } = await ctx.centreDocs(imp, S.participants, makeThumb);
  if (cid2 !== cid) throw new Error(`${r.centre.name}: the Centre's name changed while editing; reload the page and try again.`);
  await D.importCentre(S.ed, cid, centreDoc, participants);
  return { imp, stamp: fpOf(centreDoc, participants) };   // what the Centre looks like now, for a later save in the same session
}
const saveError = e => e && e.code === "permission-denied" ? "Not allowed: the year must be Setting up, and the database rules must allow chief tabulators (see ADMIN_GUIDE)." : (e && e.message) || "Couldn't save. Try again.";

/** Draws the editor into `view`. `done(message)` returns to the Centre forms list. */
export function vEditCentre(view, ctx, done) {
  const { S, cfg, phase, D } = ctx, config = cfg(), r = E.r;
  const ro = phase() !== "setup";
  const indEvents = (config.events || []).filter(e => e.type === "individual").map(e => e.name);
  const teamEvents = (config.events || []).filter(e => e.type === "team").map(e => e.name);
  const gLabel = code => (config.groups || []).find(g => g.code === code)?.label || "";
  const dis = ro ? "disabled" : "";
  const evOptions = (list, cur) => `<option value="">Choose…</option>${(cur && !list.includes(cur) ? [cur, ...list] : list).map(n => `<option value="${esc(n)}" ${n === cur ? "selected" : ""}>${esc(n)}${list.includes(n) ? "" : " (not in rules)"}</option>`).join("")}`;
  const personLabel = p => `${norm(p.name) || "(no name)"}${p.dob ? " · " + fmtDate(p.dob) : ""}${gLabel(groupForDob(config, p.dob)) ? " · " + gLabel(groupForDob(config, p.dob)) : ""}`;
  const personOptions = cur => `<option value="">Choose…</option>${[...r.people].sort((a, b) => norm(a.name).localeCompare(norm(b.name))).map(p => `<option value="${esc(p.key)}" ${p.key === cur ? "selected" : ""}>${esc(personLabel(p))}</option>`).join("")}`;
  const sakhaList = `<datalist id="ceSakhas">${(r.centre.sakhas || []).map(s => `<option value="${esc(s)}">`).join("")}</datalist>`;
  const counts = p => { const i = r.entries.filter(e => e.pkey === p.key).length, t = r.teams.filter(x => x.members.some(m => m.pkey === p.key)).length; return `${i} individual${t ? ` · ${t} team` : ""}`; };
  const groupCell = p => { const g = groupForDob(config, p.dob); return g === "none" ? '<span class="chip bad">not eligible</span>' : esc(gLabel(g) || "—"); };
  const thumb = p => p.photo ? `<img class="thumb" src="${esc(p.photo.url)}" alt="New photo of ${esc(p.name)}">` : p.photoUrl ? `<img class="thumb" src="${esc(p.photoUrl)}" alt="Photo of ${esc(p.name)}">` : '<span class="chip bad">none</span>';

  const order = name => { const i = (config.events || []).findIndex(e => e.name === name); return i < 0 ? 999 : i; };
  const entryIdx = r.entries.map((e, i) => i).sort((a, b) => order(r.entries[a].event) - order(r.entries[b].event) || r.entries[a].pos.localeCompare(r.entries[b].pos) || a - b);
  const q = E.filter.toLowerCase();

  view.innerHTML = `<div class="view ce-view">
    <div class="vhead"><div><h2>Edit entries · ${esc(r.centre.name)}</h2>
      <p>Correct people, individual entries and teams. Saving works like uploading this Centre's form again: chest numbers and photos stay. Then build the event lists again (step 3 on Centre forms).</p></div>
      <div class="actions"><button class="btn" id="ceBack">← Centre forms</button><span class="small warn-text" id="ceDirty" ${E.dirty ? "" : "hidden"}>Unsaved changes</span>
        <button class="btn primary" id="ceSave" ${ro ? "disabled" : ""}>Save changes</button></div></div>
    ${ro ? `<div class="banner info">This year is not being set up, so entries are read-only. Switch the year back to Setting up under Years to change them.</div>` : ""}
    <div id="ceIssues" aria-live="polite"></div>
    ${sakhaList}
    <section class="card"><h3>Centre details</h3>
      <div class="ce-grid">
        <label class="lbl col">Sakhas (one per line)<textarea class="in" id="ceSakhasTxt" rows="4" ${dis}>${esc((r.centre.sakhas || []).join("\n"))}</textarea></label>
        <div class="ce-sub">
          <label class="lbl col">Number of Shakhas (for the fee)<input class="in" type="number" min="0" max="200" data-c="sakhaCount" value="${esc(r.centre.sakhaCount ?? "")}" ${dis}></label>
          <label class="lbl col">President<input class="in" data-c="president" maxlength="100" value="${esc(r.centre.president || "")}" ${dis}></label>
          <label class="lbl col">Secretary<input class="in" data-c="secretary" maxlength="100" value="${esc(r.centre.secretary || "")}" ${dis}></label>
          <label class="lbl col">Contact<input class="in" data-c="phone" maxlength="100" value="${esc(r.centre.phone || "")}" ${dis}></label>
          <label class="lbl col">Food: participants + guests<input class="in" type="number" min="0" data-food="total" value="${esc(r.centre.food?.total ?? "")}" ${dis}></label>
          <label class="lbl col">Dinner<input class="in" type="number" min="0" data-food="dinner" value="${esc(r.centre.food?.dinner ?? "")}" ${dis}></label>
        </div>
      </div></section>
    <section class="card"><div class="ce-h"><h3>People (${r.people.length})</h3>
        <input class="in" id="ceFilter" placeholder="Find a name" aria-label="Find a person" value="${esc(E.filter)}">
        <button class="btn" id="ceAddPerson" ${dis}>+ Add a person</button></div>
      <div class="scroll"><table class="ce-table"><thead><tr><th>Photo</th><th>Chest</th><th>Name</th><th>Gender</th><th>Date of birth</th><th>Group</th><th>Sakha</th><th>Membership no.</th><th>WhatsApp</th><th>Events</th><th></th></tr></thead><tbody>
      ${r.people.map((p, i) => (q && !norm(p.name).toLowerCase().includes(q)) ? "" : `<tr data-row="p${i}">
        <td>${thumb(p)}<label class="ce-photo ${ro ? "hidden" : ""}">Change<input type="file" accept="image/*" data-photo="${i}" ${dis} aria-label="New photo for ${esc(p.name)}"></label></td>
        <td class="num">${esc(p.chest || "—")}</td>
        <td><input class="in" data-p="${i}" data-f="name" maxlength="100" value="${esc(p.name)}" aria-label="Name" ${dis}></td>
        <td><select class="in" data-p="${i}" data-f="gender" aria-label="Gender of ${esc(p.name)}" ${dis}>${["", "Male", "Female"].map(g => `<option value="${g}" ${p.gender === g ? "selected" : ""}>${g || "—"}</option>`).join("")}</select></td>
        <td><input class="in" type="date" data-p="${i}" data-f="dob" value="${esc(p.dob)}" aria-label="Date of birth of ${esc(p.name)}" ${dis}></td>
        <td data-grp="${i}">${groupCell(p)}</td>
        <td><input class="in" data-p="${i}" data-f="sakha" list="ceSakhas" maxlength="100" value="${esc(p.sakha)}" aria-label="Sakha of ${esc(p.name)}" ${dis}></td>
        <td><input class="in" data-p="${i}" data-f="membership" maxlength="40" value="${esc(p.membership)}" aria-label="Membership no. of ${esc(p.name)}" ${dis}></td>
        <td><input class="in" data-p="${i}" data-f="phone" inputmode="numeric" maxlength="14" value="${esc(p.phone)}" aria-label="WhatsApp no. of ${esc(p.name)}" ${dis}></td>
        <td class="small nowrap">${counts(p)}</td>
        <td><button class="btn danger ce-x" data-rmp="${i}" ${dis} aria-label="Remove ${esc(p.name)}">Remove</button></td></tr>`).join("") || '<tr><td colspan="11" class="muted">Nobody yet.</td></tr>'}
      </tbody></table></div></section>
    <section class="card"><div class="ce-h"><h3>Individual entries (${r.entries.length})</h3><button class="btn" id="ceAddEntry" ${dis}>+ Add an entry</button></div>
      <p class="small muted">The age group follows the person's date of birth.</p>
      <div class="scroll"><table class="ce-table"><thead><tr><th>Event</th><th>Place at Centre</th><th>Who</th><th>Group</th><th></th></tr></thead><tbody>
      ${entryIdx.map(i => { const e = r.entries[i], p = r.people.find(x => x.key === e.pkey); return `<tr data-row="e${i}">
        <td><select class="in" data-e="${i}" data-f="event" aria-label="Event" ${dis}>${evOptions(indEvents, e.event)}</select></td>
        <td><select class="in" data-e="${i}" data-f="pos" aria-label="Place" ${dis}>${PLACES.map(x => `<option ${x === e.pos ? "selected" : ""}>${x}</option>`).join("")}</select></td>
        <td><select class="in ce-person" data-e="${i}" data-f="pkey" aria-label="Who" ${dis}>${personOptions(e.pkey)}</select></td>
        <td data-egrp="${i}">${esc(gLabel(entryGroup(config, e, p)) || "—")}</td>
        <td><button class="btn danger ce-x" data-rme="${i}" ${dis} aria-label="Remove this entry">Remove</button></td></tr>`; }).join("") || '<tr><td colspan="5" class="muted">No individual entries.</td></tr>'}
      </tbody></table></div></section>
    <section class="card"><div class="ce-h"><h3>Teams (${r.teams.length})</h3><button class="btn" id="ceAddTeam" ${dis}>+ Add a team</button></div>
      <div class="ce-teams">${r.teams.map((t, i) => `<div class="ce-team" data-row="t${i}">
        <div class="ce-team-h">
          <label class="lbl col">Event<select class="in" data-t="${i}" data-f="event" ${dis}>${evOptions(teamEvents, t.event)}</select></label>
          <label class="lbl col">Place at Centre<select class="in" data-t="${i}" data-f="pos" ${dis}>${PLACES.map(x => `<option ${x === t.pos ? "selected" : ""}>${x}</option>`).join("")}</select></label>
          <label class="lbl col">Sakha<input class="in" data-t="${i}" data-f="sakha" list="ceSakhas" maxlength="100" value="${esc(t.sakha)}" ${dis}></label>
          <label class="lbl col ce-wide">Song(s) / notes<input class="in" data-t="${i}" data-f="notes" maxlength="300" value="${esc(t.notes)}" ${dis}></label>
          <button class="btn danger ce-x" data-rmt="${i}" ${dis}>Remove team</button></div>
        <table class="ce-table ce-members"><thead><tr><th>#</th><th>Member</th><th>Role</th><th></th></tr></thead><tbody>
          ${t.members.map((m, j) => `<tr><td class="num">${j + 1}</td><td><select class="in ce-person" data-t="${i}" data-m="${j}" data-f="pkey" aria-label="Member ${j + 1}" ${dis}>${personOptions(m.pkey)}</select></td>
            <td><select class="in" data-t="${i}" data-m="${j}" data-f="role" aria-label="Role of member ${j + 1}" ${dis}>${["Member", "Substitute"].map(x => `<option ${x === m.role ? "selected" : ""}>${x}</option>`).join("")}</select></td>
            <td><button class="btn danger ce-x" data-rmm="${i}:${j}" ${dis} aria-label="Remove member ${j + 1}">Remove</button></td></tr>`).join("")}
        </tbody></table>
        <button class="btn" data-addm="${i}" ${dis}>+ Add a member</button></div>`).join("") || '<p class="muted">No teams.</p>'}</div></section>
  </div>`;

  // ---------------- checks
  const showIssues = () => {
    const iss = checkCentre(r, config), block = iss.filter(x => x.block), warn = iss.filter(x => !x.block);
    const box = $("#ceIssues"); if (!box) return iss;
    box.innerHTML = !iss.length ? `<div class="banner ok small">No problems found.</div>`
      : `<details class="ce-issues" ${block.length ? "open" : ""}><summary>${block.length ? `<b class="bad-text">${block.length} to fix before saving</b>${warn.length ? " · " : ""}` : ""}${warn.length ? `${warn.length} warning${warn.length === 1 ? "" : "s"} (you can still save)` : ""}</summary>
          <div class="issues">${iss.map(x => `<div class="${x.block ? "ce-block" : "photo"}"><a href="#centres" data-goto="${esc(x.at)}">${esc(x.sheet)}</a>: ${esc(x.msg)}</div>`).join("")}</div></details>`;
    $$("[data-row]", view).forEach(tr => { const mine = iss.filter(x => x.at === tr.dataset.row); tr.classList.toggle("ce-bad", mine.some(x => x.block)); tr.classList.toggle("ce-warn", mine.length > 0 && !mine.some(x => x.block)); });
    $$("[data-goto]", box).forEach(a => a.onclick = ev => { ev.preventDefault(); const t = $(`[data-row="${CSS.escape(a.dataset.goto)}"]`, view);
      if (!t) { E.filter = ""; redraw(); return setTimeout(() => $(`[data-row="${CSS.escape(a.dataset.goto)}"]`, view)?.scrollIntoView({ block: "center" }), 0); }
      t.scrollIntoView({ block: "center" }); t.querySelector("input,select")?.focus({ preventScroll: true }); });
    return iss;
  };
  const changed = () => { E.dirty = true; $("#ceDirty").hidden = false; showIssues(); };
  const redraw = () => { const y = window.scrollY; vEditCentre(view, ctx, done); window.scrollTo(0, y); };
  // a person's name or date of birth shows in every "Who" list, so refresh those lists (keeping focus where it is)
  const refreshPersonLists = () => $$("select.ce-person", view).forEach(s => { const v = s.value; s.innerHTML = personOptions(v); s.value = v; });

  // ---------------- edits
  $("#ceSakhasTxt").onchange = e => { r.centre.sakhas = e.target.value.split(/\n/).map(norm).filter(Boolean); changed(); redraw(); };
  $$("[data-c]", view).forEach(inp => inp.onchange = () => { const k = inp.dataset.c; r.centre[k] = k === "sakhaCount" ? (inp.value === "" ? null : Math.max(0, Math.round(+inp.value))) : norm(inp.value); changed(); });
  $$("[data-food]", view).forEach(inp => inp.onchange = () => { r.centre.food = { ...(r.centre.food || {}), [inp.dataset.food]: Math.max(0, Math.round(+inp.value || 0)) }; changed(); });
  $$("[data-p]", view).forEach(inp => inp.onchange = () => {
    const p = r.people[+inp.dataset.p], f = inp.dataset.f; p[f] = f === "phone" ? inp.value.replace(/\s/g, "") : f === "gender" || f === "dob" ? inp.value : norm(inp.value);
    if (f === "dob") $(`[data-grp="${inp.dataset.p}"]`, view).innerHTML = groupCell(p);
    if (f === "name" || f === "dob") refreshPersonLists();
    if (f === "dob") r.entries.forEach((e, i) => { const c = $(`[data-egrp="${i}"]`, view); if (c && e.pkey === p.key) c.textContent = gLabel(entryGroup(config, e, p)) || "—"; });
    changed();
  });
  $$("[data-photo]", view).forEach(inp => inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (f.size > 8 * 1024 * 1024) return toast("That photo is over 8 MB. Use a smaller one.", "bad");
    const data = new Uint8Array(await f.arrayBuffer()), ext = (f.name.split(".").pop() || "jpg").toLowerCase();
    const url = await makeThumb(data, ext);
    if (!url) return toast("Couldn't read that picture. Use a JPG or PNG photo.", "bad");
    r.people[+inp.dataset.photo].photo = { data, ext, url }; changed(); redraw();
  });
  $$("[data-e]", view).forEach(s => s.onchange = () => {
    const e = r.entries[+s.dataset.e]; e[s.dataset.f] = s.value;
    const c = $(`[data-egrp="${s.dataset.e}"]`, view); if (c) c.textContent = gLabel(entryGroup(config, e, r.people.find(x => x.key === e.pkey))) || "—";
    changed();
  });
  $$("[data-t]", view).forEach(s => s.onchange = () => {
    const t = r.teams[+s.dataset.t];
    if (s.dataset.m != null) t.members[+s.dataset.m][s.dataset.f] = s.value; else t[s.dataset.f] = s.dataset.f === "event" || s.dataset.f === "pos" ? s.value : norm(s.value);
    changed();
  });
  $("#ceFilter").oninput = e => { E.filter = e.target.value; const q2 = E.filter.toLowerCase();
    $$('tr[data-row^="p"]', view).forEach(tr => { const p = r.people[+tr.dataset.row.slice(1)]; tr.hidden = !!q2 && !norm(p.name).toLowerCase().includes(q2); }); };

  // ---------------- add / remove
  $("#ceAddPerson").onclick = () => {
    E.seq++; r.people.push({ key: `new-${Date.now().toString(36)}-${E.seq}`, oldPid: "", name: "", gender: "", dob: "", sakha: "", membership: "", phone: "", photoUrl: "", photo: null, chest: "" });
    E.filter = ""; changed(); redraw(); $(`[data-row="p${r.people.length - 1}"] input[data-f="name"]`, view)?.focus();
  };
  $("#ceAddEntry").onclick = () => { r.entries.push({ event: "", group: "", pos: "1st", pkey: "" }); changed(); redraw(); $(`[data-row="e${r.entries.length - 1}"] select`, view)?.focus(); };
  $("#ceAddTeam").onclick = () => { r.teams.push({ event: "", pos: "1st", sakha: "", notes: "", members: [] }); changed(); redraw(); $(`[data-row="t${r.teams.length - 1}"] select`, view)?.focus(); };
  $$("[data-addm]", view).forEach(b => b.onclick = () => { const t = r.teams[+b.dataset.addm]; t.members.push({ pkey: "", role: "Member" }); changed(); redraw(); });
  $$("[data-rme]", view).forEach(b => b.onclick = () => { r.entries.splice(+b.dataset.rme, 1); changed(); redraw(); });
  $$("[data-rmm]", view).forEach(b => b.onclick = () => { const [i, j] = b.dataset.rmm.split(":").map(Number); r.teams[i].members.splice(j, 1); changed(); redraw(); });
  $$("[data-rmt]", view).forEach(b => b.onclick = async () => {
    const t = r.teams[+b.dataset.rmt];
    if (await confirmBox(b.closest(".ce-team"), { title: `Remove the ${t.event || "new"} team (${t.pos}, ${t.sakha || "no Sakha"})?`, body: "Its members stay in the People list. Nothing changes until you save.", confirmLabel: "Remove team", danger: true })) {
      r.teams.splice(+b.dataset.rmt, 1); changed(); redraw();
    }
  });
  $$("[data-rmp]", view).forEach(b => b.onclick = async () => {
    const i = +b.dataset.rmp, p = r.people[i], ne = r.entries.filter(e => e.pkey === p.key).length, nt = r.teams.filter(t => t.members.some(m => m.pkey === p.key)).length;
    if (await confirmBox(b.closest(".card"), { title: `Remove ${norm(p.name) || "this person"}?`, body: `${ne || nt ? `Their ${ne} individual entr${ne === 1 ? "y" : "ies"} and ${nt} team place${nt === 1 ? "" : "s"} are removed too. ` : ""}${p.chest ? `Chest number ${p.chest} will no longer be used. ` : ""}Nothing changes until you save.`, confirmLabel: "Remove", danger: true })) {
      r.people.splice(i, 1); r.entries = r.entries.filter(e => e.pkey !== p.key); r.teams.forEach(t => { t.members = t.members.filter(m => m.pkey !== p.key); });
      changed(); redraw();
    }
  });

  // ---------------- back and save
  $("#ceBack").onclick = async () => {
    if (E.dirty && !(await confirmBox($("#ceIssues"), { title: "Discard your changes?", body: `Your changes to ${r.centre.name} are not saved.`, confirmLabel: "Discard", danger: true }))) return;
    E = null; window.onbeforeunload = null; done("");
  };
  $("#ceSave").onclick = async () => {
    const iss = showIssues(), block = iss.filter(x => x.block);
    if (block.length) { $("#ceIssues details")?.setAttribute("open", ""); $("#ceIssues").scrollIntoView({ block: "start" }); return toast(`Fix ${block.length} problem${block.length === 1 ? "" : "s"} marked in red first.`, "bad"); }
    const btn = $("#ceSave"); btn.disabled = true; btn.textContent = "Saving…";
    try {
      const { imp } = await saveOne(ctx, E.cid, r, E.stamp, config);
      D.logAdmin(S.ed, "edit-centre", `${r.centre.name} edited on the website: ${imp.people.length} people, ${imp.entries.length} entries, ${imp.teams.length} teams`);
      const name = r.centre.name; E = null; window.onbeforeunload = null;
      done(`<div class="banner ok"><b>${esc(name)} saved.</b> Build the event lists again (below) so the lists, chest numbers and admit cards include the changes.</div>`);
      toast(`${name} saved`, "ok");
    } catch (e) {
      console.warn(e); btn.disabled = false; btn.textContent = "Save changes";
      toast(saveError(e), "bad");
    }
  };
  showIssues();
}

// ================================================================ edit by event (like the event-wise registration list)
/** Every list: individual events once per age group, team events once. Key: "event|group". */
export function eventKeys(config) {
  const out = [];
  for (const ev of config.events || []) {
    if (ev.type === "team") out.push({ key: `${ev.name}|op`, ev: ev.name, grp: "op", team: true });
    else for (const g of config.groups || []) out.push({ key: `${ev.name}|${g.code}`, ev: ev.name, grp: g.code, team: false });
  }
  return out;
}
function loadAll(ctx, extra) {
  const { S } = ctx; if (!S.loaded.participants || !S.centres.size) return;
  const rs = new Map(), stamps = new Map();
  for (const [cid, c] of [...S.centres.entries()].sort((a, b) => (a[1].name || "").localeCompare(b[1].name || ""))) { rs.set(cid, fromSaved(cid, c, S.participants)); stamps.set(cid, fingerprint(S, cid)); }
  E = { ed: S.ed, rs, stamps, changed: new Set(), seq: 0, ...extra };
  leaveGuard();
}
export function startEventEdit(ctx, key = "") { loadAll(ctx, { mode: "event", key, add: null }); }
export function startTidy(ctx) { loadAll(ctx, { mode: "tidy", only: "", notSame: new Set(), notSameSakha: new Set() }); }

export function vEditEvent(view, ctx, done) {
  const { S, cfg, phase, D } = ctx, config = cfg(), ro = phase() !== "setup", dis = ro ? "disabled" : "";
  const keys = eventKeys(config);
  const gLabel = code => (config.groups || []).find(g => g.code === code)?.label || (code === "op" ? "Team" : code);
  // how many entries each list has now (from the edits in hand)
  const count = k => { let n = 0; for (const r of E.rs.values()) {
    const by = new Map(r.people.map(p => [p.key, p]));
    n += k.team ? r.teams.filter(t => t.event === k.ev).length : r.entries.filter(e => e.event === k.ev && entryGroup(config, e, by.get(e.pkey)) === k.grp).length; } return n; };
  if (!keys.some(k => k.key === E.key)) E.key = (keys.find(k => count(k) > 0) || keys[0] || {}).key || "";
  const K = keys.find(k => k.key === E.key), idx = keys.indexOf(K);
  const def = K ? eventDef(config, K.ev) : null;
  const centreName = cid => E.rs.get(cid)?.centre.name || cid;
  const fits = p => K && !K.team && groupForDob(config, p.dob) === K.grp;
  const pname = p => norm(p.name) || "(no name)";
  const personOpts = (r, cur, onlyGroup) => `<option value="">Choose…</option>${[...r.people].filter(p => p.key === cur || !onlyGroup || fits(p)).sort((a, b) => pname(a).localeCompare(pname(b)))
    .map(p => `<option value="${esc(p.key)}" ${p.key === cur ? "selected" : ""}>${esc(pname(p))}${p.dob ? " · " + esc(fmtDate(p.dob)) : ""}${p.chest ? " · " + esc(p.chest) : ""}</option>`).join("")}`;
  const sakhaList = r => (r.centre.sakhas || []).map(x => `<option value="${esc(x)}">`).join("");

  // the rows of this list: individual entries [{cid, i, e, p}] or teams [{cid, i, t}]
  const rows = [];
  if (K) for (const [cid, r] of E.rs) {
    const by = new Map(r.people.map(p => [p.key, p]));
    if (K.team) r.teams.forEach((t, i) => { if (t.event === K.ev) rows.push({ cid, i, t }); });
    else r.entries.forEach((e, i) => { const p = by.get(e.pkey); if (e.event === K.ev && entryGroup(config, e, p) === K.grp) rows.push({ cid, i, e, p }); });
  }
  rows.sort((a, b) => centreName(a.cid).localeCompare(centreName(b.cid)) || (a.e || a.t).pos.localeCompare((b.e || b.t).pos) || a.i - b.i);
  const ch = E.changed.size;

  view.innerHTML = `<div class="view ce-view">
    <div class="vhead"><div><h2>Edit by event</h2>
      <p>Every Centre's entries for one event, like the event-wise registration list. Saving saves each changed Centre like a new upload of its form: chest numbers and photos stay. Then build the event lists again.</p></div>
      <div class="actions"><button class="btn" id="evBack">← Centre forms</button><span class="small warn-text" id="evDirty" ${ch ? "" : "hidden"}>Unsaved: ${ch} Centre${ch === 1 ? "" : "s"}</span>
        <button class="btn primary" id="evSave" ${ro ? "disabled" : ""}>Save changes</button></div></div>
    ${ro ? `<div class="banner info">This year is not being set up, so entries are read-only. Switch the year back to Setting up under Years to change them.</div>` : ""}
    <div class="picker ce-picker">
      <button class="btn" id="evPrev" ${idx > 0 ? "" : "disabled"} aria-label="Previous event">‹</button>
      <select class="sel" id="evPick" aria-label="Event">${keys.map(k => `<option value="${esc(k.key)}" ${k.key === E.key ? "selected" : ""}>${esc(k.ev)} · ${esc(gLabel(k.grp))} (${count(k)})</option>`).join("")}</select>
      <button class="btn" id="evNext" ${idx >= 0 && idx < keys.length - 1 ? "" : "disabled"} aria-label="Next event">›</button>
      <span class="muted small">${def ? `${def.gender && def.gender !== "Any" ? `${def.gender} only · ` : ""}${K.team ? `${def.teamMin}–${def.teamMax} members${def.substitutes ? ` + up to ${def.substitutes} substitutes` : ""}` : "1st and 2nd from each Centre"}` : ""}</span>
    </div>
    <div id="evIssues" aria-live="polite"></div>
    ${!K ? '<p class="muted">No events in this year\'s rules.</p>' : K.team ? teamsHtml() : indHtml()}
  </div>`;

  function indHtml() {
    const centres = [...E.rs.keys()];
    const A = E.add && E.add.key === E.key ? E.add : (E.add = { key: E.key, cid: "", pkey: "", pos: "1st", np: null });
    const r = A.cid ? E.rs.get(A.cid) : null;
    return `<section class="card"><h3>${esc(K.ev)} · ${esc(gLabel(K.grp))} (${rows.length})</h3>
      <div class="scroll"><table class="ce-table"><thead><tr><th>Chest</th><th>Name</th><th>Gender</th><th>Date of birth</th><th>Sakha</th><th>Centre</th><th>Place at Centre</th><th></th></tr></thead><tbody>
      ${rows.map(({ cid, i, p, e }) => `<tr data-row="${esc(cid)}:e${i}">
        <td class="num">${esc(p?.chest || "—")}</td>
        <td>${p ? `<input class="in" data-pn="${esc(cid)}:${esc(p.key)}" maxlength="100" value="${esc(p.name)}" aria-label="Name" ${dis}>` : '<span class="bad-text">nobody chosen</span>'}</td>
        <td>${p ? `<select class="in" data-pg="${esc(cid)}:${esc(p.key)}" aria-label="Gender of ${esc(p.name)}" ${dis}>${["", "Male", "Female"].map(g => `<option value="${g}" ${p.gender === g ? "selected" : ""}>${g || "—"}</option>`).join("")}</select>` : ""}</td>
        <td class="nowrap">${p?.dob ? esc(fmtDate(p.dob)) : "—"}</td>
        <td>${esc(p?.sakha || "")}</td>
        <td>${esc(centreName(cid))}</td>
        <td><select class="in" data-pos="${esc(cid)}:${i}" aria-label="Place at Centre" ${dis}>${PLACES.map(x => `<option ${x === e.pos ? "selected" : ""}>${x}</option>`).join("")}</select></td>
        <td><button class="btn danger ce-x" data-rm="${esc(cid)}:${i}" ${dis} aria-label="Remove ${esc(p?.name || "this entry")} from ${esc(K.ev)}">Remove</button></td></tr>`).join("") || '<tr><td colspan="8" class="muted">No entries for this event yet.</td></tr>'}
      </tbody></table></div>
      ${ro ? "" : `<div class="ce-add">
        <h4>Add an entry</h4>
        <div class="ce-add-row">
          <label class="lbl col">Centre<select class="in" id="adC"><option value="">Choose…</option>${centres.map(c => `<option value="${esc(c)}" ${c === A.cid ? "selected" : ""}>${esc(centreName(c))}</option>`).join("")}</select></label>
          <label class="lbl col">Who (${esc(gLabel(K.grp))})<select class="in ce-person" id="adP" ${r ? "" : "disabled"}>${r ? personOpts(r, A.pkey, true).replace('<option value="">Choose…</option>', `<option value="">Choose…</option><option value="__new" ${A.pkey === "__new" ? "selected" : ""}>+ New person…</option>`) : ""}</select></label>
          <label class="lbl col">Place at Centre<select class="in" id="adPos">${PLACES.map(x => `<option ${x === A.pos ? "selected" : ""}>${x}</option>`).join("")}</select></label>
          <button class="btn primary" id="adGo" ${r ? "" : "disabled"}>Add</button>
        </div>
        ${r && A.pkey === "__new" ? `<div class="ce-add-row"><datalist id="adSakhas">${sakhaList(r)}</datalist>
          <label class="lbl col">Name<input class="in" id="npName" maxlength="100" value="${esc(A.np?.name || "")}"></label>
          <label class="lbl col">Date of birth<input class="in" type="date" id="npDob" value="${esc(A.np?.dob || "")}"></label>
          <label class="lbl col">Gender<select class="in" id="npGender">${["", "Male", "Female"].map(g => `<option value="${g}" ${(A.np?.gender || "") === g ? "selected" : ""}>${g || "—"}</option>`).join("")}</select></label>
          <label class="lbl col">Sakha<input class="in" id="npSakha" list="adSakhas" maxlength="100" value="${esc(A.np?.sakha || "")}"></label>
          <p class="small muted">Add their photo, membership and WhatsApp numbers later under Edit entries for the Centre.</p></div>` : ""}
      </div>`}</section>`;
  }
  function teamsHtml() {
    return `<section class="card"><div class="ce-h"><h3>${esc(K.ev)} (${rows.length} team${rows.length === 1 ? "" : "s"})</h3>
      ${ro ? "" : `<label class="lbl">Add a team for <select class="in" id="atC"><option value="">Choose a Centre…</option>${[...E.rs.keys()].map(c => `<option value="${esc(c)}">${esc(centreName(c))}</option>`).join("")}</select></label>`}</div>
      <div class="ce-teams">${rows.map(({ cid, i, t }) => { const r = E.rs.get(cid), id = `${esc(cid)}:${i}`; return `<div class="ce-team" data-row="${esc(cid)}:t${i}">
        <datalist id="sk-${esc(cid)}">${sakhaList(r)}</datalist>
        <div class="ce-team-h">
          <div class="lbl col">Centre<b>${esc(centreName(cid))}</b></div>
          <label class="lbl col">Place at Centre<select class="in" data-tf="${id}:pos" ${dis}>${PLACES.map(x => `<option ${x === t.pos ? "selected" : ""}>${x}</option>`).join("")}</select></label>
          <label class="lbl col">Sakha<input class="in" data-tf="${id}:sakha" list="sk-${esc(cid)}" maxlength="100" value="${esc(t.sakha)}" ${dis}></label>
          <label class="lbl col ce-wide">Song(s) / notes<input class="in" data-tf="${id}:notes" maxlength="300" value="${esc(t.notes)}" ${dis}></label>
          <button class="btn danger ce-x" data-rmt="${id}" ${dis}>Remove team</button></div>
        <table class="ce-table ce-members"><thead><tr><th>#</th><th>Member</th><th>Role</th><th></th></tr></thead><tbody>
          ${t.members.map((m, j) => `<tr><td class="num">${j + 1}</td><td><select class="in ce-person" data-tm="${id}:${j}:pkey" aria-label="Member ${j + 1}" ${dis}>${personOpts(r, m.pkey, false)}</select></td>
            <td><select class="in" data-tm="${id}:${j}:role" aria-label="Role of member ${j + 1}" ${dis}>${["Member", "Substitute"].map(x => `<option ${x === m.role ? "selected" : ""}>${x}</option>`).join("")}</select></td>
            <td><button class="btn danger ce-x" data-rmm="${id}:${j}" ${dis} aria-label="Remove member ${j + 1}">Remove</button></td></tr>`).join("")}
        </tbody></table>
        <button class="btn" data-addm="${id}" ${dis}>+ Add a member</button></div>`; }).join("") || '<p class="muted">No teams for this event yet.</p>'}</div></section>`;
  }

  // ---------------- checks: problems in this event, and anything blocking in the Centres you changed
  const showIssues = () => {
    const box = $("#evIssues"); const here = [], blockElsewhere = [];
    for (const [cid, r] of E.rs) {
      const iss = checkCentre(r, config), mineRows = new Set(rows.filter(x => x.cid === cid).map(x => (K.team ? "t" : "e") + x.i));
      const inEvent = x => mineRows.has(x.at) || (!K.team && x.at[0] === "p" && rows.some(y => y.cid === cid && y.p && r.people.indexOf(y.p) === +x.at.slice(1)) && !/no photo|no gender/.test(x.msg));
      for (const x of iss) { if (inEvent(x)) here.push({ ...x, cid }); else if (x.block && E.changed.has(cid)) blockElsewhere.push({ ...x, cid }); }
    }
    const block = here.filter(x => x.block).length + blockElsewhere.length;
    if (box) {
      box.innerHTML = !here.length && !blockElsewhere.length ? `<div class="banner ok small">No problems found in this event.</div>`
        : `<details class="ce-issues" ${block ? "open" : ""}><summary>${block ? `<b class="bad-text">${block} to fix before saving</b>${here.length - here.filter(x => x.block).length ? " · " : ""}` : ""}${here.filter(x => !x.block).length ? `${here.filter(x => !x.block).length} warning(s) in this event (you can still save)` : ""}</summary>
          <div class="issues">${[...blockElsewhere, ...here].map(x => `<div class="${x.block ? "ce-block" : "photo"}">${esc(centreName(x.cid))} · ${esc(x.sheet)}: ${esc(x.msg)}</div>`).join("")}</div></details>`;
      $$("[data-row]", view).forEach(tr => { const [cid, at] = tr.dataset.row.split(":"); const mine = here.filter(x => x.cid === cid && x.at === at);
        tr.classList.toggle("ce-bad", mine.some(x => x.block)); tr.classList.toggle("ce-warn", mine.length > 0 && !mine.some(x => x.block)); });
    }
    return { block, blockElsewhere };
  };
  const touch = cid => { E.changed.add(cid); const d = $("#evDirty"); if (d) { d.hidden = false; d.textContent = `Unsaved: ${E.changed.size} Centre${E.changed.size === 1 ? "" : "s"}`; } showIssues(); };
  const redraw = () => { const y = window.scrollY; vEditEvent(view, ctx, done); window.scrollTo(0, y); };
  const split = s2 => { const k = s2.split(":"); return [k[0], ...k.slice(1)]; };
  const findP = (cid, key) => E.rs.get(cid)?.people.find(p => p.key === key);

  // ---------------- picking the event
  const go = k => { E.key = k; E.add = null; vEditEvent(view, ctx, done); window.scrollTo(0, 0); };
  $("#evPick").onchange = e => go(e.target.value);
  $("#evPrev").onclick = () => idx > 0 && go(keys[idx - 1].key);
  $("#evNext").onclick = () => idx < keys.length - 1 && go(keys[idx + 1].key);

  // ---------------- individual events
  $$("[data-pn]", view).forEach(inp => inp.onchange = () => { const [cid, key] = split(inp.dataset.pn); const p = findP(cid, key); if (p) { p.name = norm(inp.value); touch(cid); } });
  $$("[data-pg]", view).forEach(s2 => s2.onchange = () => { const [cid, key] = split(s2.dataset.pg); const p = findP(cid, key); if (p) { p.gender = s2.value; touch(cid); } });
  $$("[data-pos]", view).forEach(s2 => s2.onchange = () => { const [cid, i] = split(s2.dataset.pos); E.rs.get(cid).entries[+i].pos = s2.value; touch(cid); redraw(); });
  $$("[data-rm]", view).forEach(b => b.onclick = () => { const [cid, i] = split(b.dataset.rm); E.rs.get(cid).entries.splice(+i, 1); touch(cid); redraw(); });
  if ($("#adC")) {
    const A = E.add;
    const keepNp = () => { if ($("#npName")) A.np = { name: $("#npName").value, dob: $("#npDob").value, gender: $("#npGender").value, sakha: $("#npSakha").value }; };
    $("#adC").onchange = e => { keepNp(); A.cid = e.target.value; A.pkey = ""; A.np = null;
      // suggest the place the Centre hasn't used yet
      const r = E.rs.get(A.cid); if (r) { const used = rows.filter(x => x.cid === A.cid).map(x => x.e.pos); A.pos = PLACES.find(x => !used.includes(x)) || "1st"; }
      redraw(); };
    $("#adP").onchange = e => { keepNp(); A.pkey = e.target.value; redraw(); $("#npName")?.focus(); };
    $("#adPos").onchange = e => { A.pos = e.target.value; };
    $("#adGo").onclick = () => {
      keepNp(); const r = E.rs.get(A.cid); if (!r) return;
      let key = A.pkey;
      if (!key) return toast("Choose who takes part.", "bad");
      if (key === "__new") {
        const np = A.np || {};
        if (!norm(np.name)) { $("#npName")?.focus(); return toast("Type the new person's name.", "bad"); }
        if (!np.dob) { $("#npDob")?.focus(); return toast("Enter the date of birth.", "bad"); }
        if (groupForDob(config, np.dob) !== K.grp) { $("#npDob")?.focus(); return toast(`That date of birth isn't in ${gLabel(K.grp)}.`, "bad"); }
        const same = r.people.find(p => nameKey(p.name, p.dob) === nameKey(np.name, np.dob));
        if (same) key = same.key;
        else { E.seq++; key = `new-${Date.now().toString(36)}-${E.seq}`;
          r.people.push({ key, oldPid: "", name: norm(np.name), gender: np.gender || "", dob: np.dob, sakha: norm(np.sakha), membership: "", phone: "", photoUrl: "", photo: null, chest: "" }); }
      }
      if (r.entries.some(e => e.event === K.ev && e.pkey === key)) return toast("That person is already in this event.", "bad");
      r.entries.push({ event: K.ev, group: K.grp, pos: A.pos, pkey: key });
      E.add = { key: E.key, cid: A.cid, pkey: "", pos: A.pos, np: null };
      touch(A.cid); redraw(); toast("Entry added (not saved yet)");
    };
  }

  // ---------------- team events
  $$("[data-tf]", view).forEach(inp => inp.onchange = () => { const [cid, i, f] = split(inp.dataset.tf); const t = E.rs.get(cid).teams[+i]; t[f] = f === "pos" ? inp.value : norm(inp.value); touch(cid); if (f === "pos") redraw(); });
  $$("[data-tm]", view).forEach(s2 => s2.onchange = () => { const [cid, i, j, f] = split(s2.dataset.tm); E.rs.get(cid).teams[+i].members[+j][f] = s2.value; touch(cid); });
  $$("[data-addm]", view).forEach(b => b.onclick = () => { const [cid, i] = split(b.dataset.addm); E.rs.get(cid).teams[+i].members.push({ pkey: "", role: "Member" }); touch(cid); redraw(); });
  $$("[data-rmm]", view).forEach(b => b.onclick = () => { const [cid, i, j] = split(b.dataset.rmm); E.rs.get(cid).teams[+i].members.splice(+j, 1); touch(cid); redraw(); });
  $$("[data-rmt]", view).forEach(b => b.onclick = async () => {
    const [cid, i] = split(b.dataset.rmt), t = E.rs.get(cid).teams[+i];
    if (await confirmBox(b.closest(".ce-team"), { title: `Remove ${centreName(cid)}'s ${t.pos} place team?`, body: "Its members stay in the Centre's list of people. Nothing changes until you save.", confirmLabel: "Remove team", danger: true })) {
      E.rs.get(cid).teams.splice(+i, 1); touch(cid); redraw();
    }
  });
  if ($("#atC")) $("#atC").onchange = e => {
    const cid = e.target.value, r = E.rs.get(cid); if (!r) return;
    const used = r.teams.filter(t => t.event === K.ev).map(t => t.pos), pos = PLACES.find(x => !used.includes(x));
    if (!pos) { e.target.value = ""; return toast(`${centreName(cid)} already has a 1st and a 2nd place team in ${K.ev}.`, "bad"); }
    r.teams.push({ event: K.ev, pos, sakha: "", notes: "", members: [] }); touch(cid); redraw();
    $(`[data-row="${CSS.escape(cid)}:t${r.teams.length - 1}"]`, view)?.scrollIntoView({ block: "center" });
  };

  // ---------------- back and save
  $("#evBack").onclick = async () => {
    if (E.changed.size && !(await confirmBox($("#evIssues"), { title: "Discard your changes?", body: `Changes to ${[...E.changed].map(centreName).join(", ")} are not saved.`, confirmLabel: "Discard", danger: true }))) return;
    E = null; window.onbeforeunload = null; done("");
  };
  $("#evSave").onclick = async () => {
    if (!E.changed.size) return toast("Nothing to save yet.");
    const { block } = showIssues();
    if (block) { $("#evIssues details")?.setAttribute("open", ""); $("#evIssues").scrollIntoView({ block: "start" }); return toast(`Fix ${block} problem${block === 1 ? "" : "s"} marked in red first.`, "bad"); }
    const btn = $("#evSave"); btn.disabled = true;
    const saved = [];
    try {
      const todo = [...E.changed];
      for (const [n, cid] of todo.entries()) {
        btn.textContent = `Saving ${n + 1} of ${todo.length}…`;
        const r = E.rs.get(cid);
        const { imp, stamp } = await saveOne(ctx, cid, r, E.stamps.get(cid), config);
        D.logAdmin(S.ed, "edit-centre", `${r.centre.name} edited by event on the website: ${imp.people.length} people, ${imp.entries.length} entries, ${imp.teams.length} teams`);
        E.changed.delete(cid); E.stamps.set(cid, stamp); saved.push(r.centre.name);
      }
      E = null; window.onbeforeunload = null;
      done(`<div class="banner ok"><b>Saved: ${esc(saved.join(", "))}.</b> Build the event lists again (below) so the lists, chest numbers and admit cards include the changes.</div>`);
      toast(`${saved.length} Centre${saved.length === 1 ? "" : "s"} saved`, "ok");
    } catch (e) {
      console.warn(e); btn.disabled = false; btn.textContent = "Save changes";
      toast((saved.length ? `Saved ${saved.join(", ")}. Not saved: ` : "") + saveError(e), "bad");
      redraw();
    }
  };
  showIssues();
}


// ================================================================ tidy names, Sakhas and duplicate people
/** Capitals as in a register: "ANNA MATHEW", "anna mathew" → "Anna Mathew"; "k.p. john" → "K. P. John". Mixed-case words
 *  ("McKenzie") are kept. For Sakha names (acronyms: true) short all-capital words such as MTC or CSI are kept. */
const ACRONYMS = new Set(["MTC", "CSI", "CNI", "MTYS", "MDYS", "YMCA", "YWCA", "OCYM", "IPC", "UAE", "USA", "UK"]);
export function tidyName(t, { acronyms = false } = {}) {
  t = norm(t).replace(/\s*\.\s*/g, ". ").replace(/\s*,\s*/g, ", ").replace(/\s+/g, " ").replace(/[ ,]+$/, "").trim();
  return t.split(" ").map(w => {
    const letters = w.replace(/[^\p{L}]/gu, "");
    if (!letters) return w;
    if (acronyms && letters === letters.toUpperCase() && !w.includes(".") && (ACRONYMS.has(letters) || /^\p{Lu}{0,2}MTC$/u.test(letters) || (letters.length <= 4 && !/[AEIOUY]/.test(letters)))) return w;
    const mixed = letters !== letters.toUpperCase() && letters !== letters.toLowerCase() && !/^\p{Lu}\p{Ll}*$/u.test(letters);
    if (mixed) return w;
    // a capital after an apostrophe only for names like D'Souza, not for "Peter's"
    return w.toLowerCase().replace(/(^|[-.(/])(\p{L})/gu, (m, x, y) => x + y.toUpperCase()).replace(/(['’])(\p{L})(?=\p{L})/gu, (m, x, y) => x + y.toUpperCase());
  }).join(" ");
}
const nkey = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const SAKHA_WORDS = new Set(["mar", "thoma", "marthoma", "mtc", "church", "parish", "sakha", "shakha", "yuvajana", "sakhyam", "ys", "yuvajanasakhyam", "the", "syrian"]);
/** Sakha spellings that mean the same place compare equal: case, dots, "Mar Thoma Church"/"MTC" and the like are ignored. */
export function sakhaKey(s) {
  const full = nkey(String(s ?? "").replace(/\bst\.?\s*/gi, "st "));
  const filler = w => SAKHA_WORDS.has(w) || (w.length >= 5 && [...SAKHA_WORDS].some(x => x.length >= 5 && lev(w, x) <= 1));   // "mathoma" too
  const core = full.split(" ").filter(w => !filler(w)).join(" ");
  return core || full;
}
function lev(a, b) {
  if (a === b) return 0; if (!a.length || !b.length) return a.length || b.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[b.length];
}
/** Two names that are probably the same person: a missing middle name, a small spelling slip, or the words in another order. */
export function similarNames(a, b) {
  a = nkey(a); b = nkey(b); if (!a || !b) return false; if (a === b) return true;
  const ta = a.split(" "), tb = b.split(" "), [sh, lo] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (sh.length >= 2 && sh.every(w => lo.includes(w))) return true;
  if ([...ta].sort().join(" ") === [...tb].sort().join(" ")) return true;
  if (ta.length >= 2 && tb.length >= 2 && ta[0] === tb[0] && ta[ta.length - 1] === tb[tb.length - 1]) return true;
  return lev(a, b) <= (Math.max(a.length, b.length) >= 10 ? 2 : 1);
}
const swappedDob = (a, b) => a && b && a !== b && a.slice(0, 4) === b.slice(0, 4) && a.slice(5, 7) === b.slice(8, 10) && a.slice(8, 10) === b.slice(5, 7);
/** Groups of people in one Centre who are probably the same person. Each group: { keys: [...], why: "..." }. */
export function findDuplicates(r, notSame = new Set()) {
  const ps = r.people, parent = ps.map((_, i) => i), why = new Map();
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i], b = ps[j];
    if (notSame.has([a.key, b.key].sort().join("|"))) continue;
    const photo = (a.photoUrl && a.photoUrl === b.photoUrl) || (a.photo && b.photo && a.photo.url === b.photo.url);
    const sameName = nkey(a.name) === nkey(b.name);
    const dobOk = !a.dob || !b.dob || a.dob === b.dob || swappedDob(a.dob, b.dob);
    let w = "";
    if (photo) w = "same photo";
    else if (sameName) w = "same name, different date of birth";
    else if (dobOk && similarNames(a.name, b.name)) w = swappedDob(a.dob, b.dob) ? "similar name, day and month of birth swapped" : !a.dob || !b.dob ? "similar name, a date of birth missing" : "similar name, same date of birth";
    if (!w) continue;
    const ri = find(i), rj = find(j); if (ri !== rj) parent[rj] = ri;
    why.set(i + "|" + j, w);
  }
  const groups = new Map();
  ps.forEach((p, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); });
  // "strong": linked by the same photo, the same name, or a similar name with the same (or swapped) date of birth;
  // someone linked only through a missing date of birth is shown but not ticked for merging
  const strong = new Set(); for (const [k, v] of why) if (!/missing/.test(v)) k.split("|").forEach(i => strong.add(+i));
  return [...groups.values()].filter(g => g.length > 1).map(g => ({ keys: g.map(i => ps[i].key), strong: g.filter(i => strong.has(i)).map(i => ps[i].key),
    why: [...new Set([...why].filter(([k]) => g.includes(+k.split("|")[0])).map(([, v]) => v))].join("; ") }));
}
/** Merge people into `keepKey`: their entries and team places move to the kept person (unless already there), empty details
 *  are filled from them, and they are removed. Returns how many duplicate entries were dropped. */
export function mergePeople(r, keepKey, otherKeys) {
  const K = r.people.find(p => p.key === keepKey); if (!K) return 0;
  let dropped = 0;
  for (const ok of otherKeys) {
    const O = r.people.find(p => p.key === ok); if (!O || O === K) continue;
    for (const f of ["gender", "sakha", "membership", "phone", "dob"]) if (!K[f] && O[f]) K[f] = O[f];
    if (!K.photo && !K.photoUrl && (O.photo || O.photoUrl)) K.photo = O.photo || { url: O.photoUrl };
    r.entries = r.entries.filter(e => {
      if (e.pkey !== ok) return true;
      if (r.entries.some(x => x.pkey === keepKey && x.event === e.event)) { dropped++; return false; }
      e.pkey = keepKey; return true;
    });
    for (const t of r.teams) {
      if (!t.members.some(m => m.pkey === ok)) continue;
      if (t.members.some(m => m.pkey === keepKey)) { t.members = t.members.filter(m => m.pkey !== ok); dropped++; }
      else t.members.forEach(m => { if (m.pkey === ok) m.pkey = keepKey; });
    }
    r.people = r.people.filter(p => p !== O);
  }
  return dropped;
}
/**
 * Sakha spellings in a Centre that probably mean the same Sakha, as groups to decide on (like duplicate people):
 * same words apart from capitals, punctuation or "Mar Thoma Church"/"MTC", or one or two letters apart.
 * Each group: { spellings: [{ spelling, people, teams, list, same }], keep, final } – `keep` is the suggested spelling to keep
 * (the Centre's own list first, then the most used), `final` the same with register capitals, and `same` marks the
 * spellings that differ from it only in capitals/punctuation/filler words (ticked by default; one-letter-apart ones are not).
 * Groups of one are included when the spelling's capitals or spacing could be tidied.
 */
export function sakhaGroups(r, notSame = new Set()) {
  const use = new Map(), add = (s2, k) => { if (!s2) return; const u = use.get(s2) || { people: 0, teams: 0, list: false }; if (k === "list") u.list = true; else u[k]++; use.set(s2, u); };
  (r.centre.sakhas || []).forEach(x => add(x, "list")); r.people.forEach(p => add(p.sakha, "people")); r.teams.forEach(t => add(t.sakha, "teams"));
  const names = [...use.keys()], key = new Map(names.map(n => [n, sakhaKey(n)]));
  const parent = new Map(names.map(n => [n, n])), find = n => (parent.get(n) === n ? n : find(parent.get(n)));
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    if (notSame.has([names[i], names[j]].sort().join("|"))) continue;
    const a = key.get(names[i]), b = key.get(names[j]);
    if (a === b || (Math.min(a.length, b.length) >= 5 && lev(a, b) <= (Math.max(a.length, b.length) >= 10 ? 2 : 1))) parent.set(find(names[j]), find(names[i]));
  }
  const groups = new Map(); names.forEach(n => { const g = find(n); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(n); });
  const out = [];
  for (const g of groups.values()) {
    const score = n => (use.get(n).list ? 1000 : 0) + use.get(n).people + use.get(n).teams;
    const keep = [...g].sort((a, b) => score(b) - score(a) || a.localeCompare(b))[0], final = tidyName(keep, { acronyms: true });
    if (g.length === 1 && (final === keep || notSame.has(keep + "|" + keep))) continue;
    out.push({ keep, final, spellings: g.sort((a, b) => score(b) - score(a) || a.localeCompare(b)).map(n => ({ spelling: n, ...use.get(n), same: key.get(n) === key.get(keep) })) });
  }
  return out.sort((a, b) => a.final.localeCompare(b.final));
}
/** Use `to` for every Sakha written `from` in a Centre (people, teams and the Centre's list). */
export function renameSakha(r, from, to) {
  to = norm(to); if (!to || from === to) return;
  r.people.forEach(p => { if (p.sakha === from) p.sakha = to; });
  r.teams.forEach(t => { if (t.sakha === from) t.sakha = to; });
  const list = (r.centre.sakhas || []).map(x => (x === from ? to : x));
  r.centre.sakhas = list.filter((x, i) => list.indexOf(x) === i);
}

export function vTidy(view, ctx, done) {
  const { S, cfg, phase, D } = ctx, config = cfg(), ro = phase() !== "setup", dis = ro ? "disabled" : "";
  const centreName = cid => E.rs.get(cid)?.centre.name || cid;
  const cids = [...E.rs.keys()].filter(c => !E.only || c === E.only);
  const gLabel = code => (config.groups || []).find(g => g.code === code)?.label || "";
  const ch = E.changed.size;
  const thumb = p => p.photo?.url || p.photoUrl ? `<img class="thumb" src="${esc(p.photo?.url || p.photoUrl)}" alt="Photo of ${esc(p.name)}">` : '<span class="chip bad">no photo</span>';

  // 1. names whose capitals or spacing would change
  const names = []; for (const cid of cids) for (const p of E.rs.get(cid).people) { const t = tidyName(p.name); if (t && t !== p.name) names.push({ cid, p, t }); }
  // 2. Sakha spellings that may be the same Sakha, per Centre
  const sak = cids.flatMap(cid => sakhaGroups(E.rs.get(cid), E.notSameSakha).map(g => ({ cid, ...g })));
  // 3. probable duplicates
  const dups = cids.flatMap(cid => findDuplicates(E.rs.get(cid), E.notSame).map(g => ({ cid, ...g })));

  view.innerHTML = `<div class="view ce-view">
    <div class="vhead"><div><h2>Tidy names and duplicates</h2>
      <p>Centre forms spell names and Sakhas in different ways, which shows on lists and certificates and can make one person into two (with two chest numbers). Check the suggestions, apply the ones that are right, then save. Saving works like uploading each changed Centre again; then build the event lists again.</p></div>
      <div class="actions"><button class="btn" id="tdBack">← Centre forms</button><span class="small warn-text" id="tdDirty" ${ch ? "" : "hidden"}>Unsaved: ${ch} Centre${ch === 1 ? "" : "s"}</span>
        <button class="btn primary" id="tdSave" ${ro ? "disabled" : ""}>Save changes</button></div></div>
    ${ro ? `<div class="banner info">This year is not being set up, so this is read-only. Switch the year back to Setting up under Years to change names.</div>` : ""}
    <div class="picker ce-picker"><label class="lbl">Centre <select class="sel" id="tdOnly"><option value="">All Centres</option>${[...E.rs.keys()].map(c => `<option value="${esc(c)}" ${c === E.only ? "selected" : ""}>${esc(centreName(c))}</option>`).join("")}</select></label>
      <span class="muted small">${dups.length} possible duplicate${dups.length === 1 ? "" : "s"} · ${sak.length} Sakha spelling${sak.length === 1 ? "" : "s"} to check · ${names.length} name${names.length === 1 ? "" : "s"} to tidy</span></div>

    <section class="card" id="tdDups"><h3>1. Possible duplicate people (${dups.length})</h3>
      <p class="small muted">The same person written two ways gets two chest numbers. Choose the record to keep, tick the ones that are the same person, and press Merge: their entries and team places move to the kept record, and details it lacks (phone, membership no., photo, gender) are copied over. Twins can have similar names and the same date of birth, so compare the photos. If they are different people, press Not the same person.</p>
      ${dups.map((g, gi) => { const r = E.rs.get(g.cid), ps = g.keys.map(k => r.people.find(p => p.key === k));
        const def = [...ps].sort((a, b) => (b.chest ? 1 : 0) - (a.chest ? 1 : 0) || (b.photoUrl || b.photo ? 1 : 0) - (a.photoUrl || a.photo ? 1 : 0) || String(a.chest || "").localeCompare(String(b.chest || "")))[0];
        const ev = p => r.entries.filter(e => e.pkey === p.key).map(e => e.event).concat(r.teams.filter(t => t.members.some(m => m.pkey === p.key)).map(t => t.event + " (team)"));
        return `<div class="ce-team td-dup" data-dup="${gi}"><div class="small"><b>${esc(centreName(g.cid))}</b> · ${esc(g.why)}</div>
          <div class="scroll"><table class="ce-table"><thead><tr><th>Keep</th><th>Merge</th><th>Photo</th><th>Chest</th><th>Name</th><th>Date of birth</th><th>Gender</th><th>Sakha</th><th>WhatsApp</th><th>Events</th></tr></thead><tbody>
          ${ps.map(p => `<tr><td><input type="radio" name="keep${gi}" value="${esc(p.key)}" ${p === def ? "checked" : ""} ${dis} aria-label="Keep ${esc(p.name)}"></td>
            <td><input type="checkbox" data-mg="${gi}" value="${esc(p.key)}" ${g.strong.includes(p.key) || p === def ? "checked" : ""} ${dis} aria-label="Merge ${esc(p.name)}"></td><td>${thumb(p)}</td><td class="num">${esc(p.chest || "—")}</td>
            <td>${esc(p.name)}</td><td class="nowrap">${p.dob ? esc(fmtDate(p.dob)) : "—"}${p.dob ? ` <span class="muted small">${esc(gLabel(groupForDob(config, p.dob)))}</span>` : ""}</td><td>${esc(p.gender || "—")}</td><td>${esc(p.sakha || "")}</td><td>${esc(p.phone || "")}</td>
            <td class="small">${esc(ev(p).join(", ") || "—")}</td></tr>`).join("")}</tbody></table></div>
          <div class="actions"><button class="btn primary" data-merge="${gi}" ${dis}>Merge into the one kept</button><button class="btn" data-notsame="${gi}" ${dis}>Not the same person</button></div></div>`; }).join("") || '<div class="banner ok small">No likely duplicates found.</div>'}
    </section>

    <section class="card" id="tdSak"><h3>2. Sakha spellings (${sak.length})</h3>
      <p class="small muted">Spellings that may be the same Sakha are shown together, like duplicate people. Choose the spelling to keep, tick the ones that are the same Sakha, check the final spelling, and press Merge. Ticked spellings are changed everywhere in that Centre: participants, teams and the Centre's Sakha list. If they are different Sakhas, press Not the same Sakha.</p>
      ${sak.map((g, gi) => `<div class="ce-team td-sk" data-skg="${gi}"><div class="small"><b>${esc(centreName(g.cid))}</b></div>
        <div class="scroll"><table class="ce-table"><thead><tr><th>Keep</th><th>${g.spellings.length > 1 ? "Merge" : ""}</th><th>Written as</th><th>People</th><th>Teams</th><th>On the Centre's list</th></tr></thead><tbody>
        ${g.spellings.map(x => `<tr><td><input type="radio" name="skkeep${gi}" value="${esc(x.spelling)}" data-final="${esc(tidyName(x.spelling, { acronyms: true }))}" ${x.spelling === g.keep ? "checked" : ""} ${dis} aria-label="Keep ${esc(x.spelling)}"></td>
          <td>${g.spellings.length > 1 ? `<input type="checkbox" data-skm="${gi}" value="${esc(x.spelling)}" ${x.same || x.spelling === g.keep ? "checked" : ""} ${dis} aria-label="Merge ${esc(x.spelling)}">` : ""}</td>
          <td>${esc(x.spelling)}</td><td class="num">${x.people}</td><td class="num">${x.teams}</td><td>${x.list ? "yes" : "—"}</td></tr>`).join("")}</tbody></table></div>
        <div class="ce-add-row"><label class="lbl col">Final spelling<input class="in" data-skfinal="${gi}" value="${esc(g.final)}" maxlength="100" ${dis}></label>
          <span class="actions"><button class="btn primary" data-skmerge="${gi}" ${dis}>${g.spellings.length > 1 ? "Merge" : "Use this spelling"}</button>${g.spellings.length > 1 ? `<button class="btn" data-sknot="${gi}" ${dis}>Not the same Sakha</button>` : `<button class="btn" data-sknot="${gi}" ${dis}>Keep as written</button>`}</span></div></div>`).join("") || '<div class="banner ok small">Every Sakha is written one way.</div>'}
    </section>

    <section class="card"><h3>3. Capitals and spacing in names (${names.length})</h3>
      <p class="small muted">ALL CAPITALS or all small letters become "Anna Mathew"; extra spaces go. Untick any you want to keep as written, or change the new spelling.</p>
      ${names.length ? `<div class="actions"><label class="lbl"><input type="checkbox" id="tdAll" checked ${dis}> All</label>${ro ? "" : '<button class="btn primary" id="tdNamesApply">Apply to the ticked names</button>'}</div>
      <div class="scroll"><table class="ce-table"><thead><tr><th></th><th>Centre</th><th>Written as</th><th>Becomes</th></tr></thead><tbody>
      ${names.map((x, i) => `<tr><td><input type="checkbox" data-nm="${i}" checked ${dis} aria-label="Tidy ${esc(x.p.name)}"></td><td>${esc(centreName(x.cid))}</td><td>${esc(x.p.name)}</td><td><input class="in" data-nmto="${i}" value="${esc(x.t)}" maxlength="100" ${dis} aria-label="New spelling"></td></tr>`).join("")}
      </tbody></table></div>` : '<div class="banner ok small">All names are tidy.</div>'}
    </section>
  </div>`;

  const touch = cid => { E.changed.add(cid); };
  const redraw = msg => { const y = window.scrollY; vTidy(view, ctx, done); window.scrollTo(0, y); if (msg) toast(msg); };
  $("#tdOnly").onchange = e => { E.only = e.target.value; redraw(); };
  $$("[data-merge]", view).forEach(b => b.onclick = () => {
    const g = dups[+b.dataset.merge], r = E.rs.get(g.cid), keep = $(`input[name="keep${b.dataset.merge}"]:checked`, view)?.value;
    if (!keep) return toast("Choose the record to keep.", "bad");
    const ticked = new Set($$(`[data-mg="${b.dataset.merge}"]:checked`, view).map(c => c.value));
    const others = g.keys.filter(k => k !== keep && ticked.has(k)), K = r.people.find(p => p.key === keep);
    if (!others.length) return toast("Tick the records to merge into the one kept.", "bad");
    const dropped = mergePeople(r, keep, others); touch(g.cid);
    redraw(`Merged into ${K.name}${dropped ? ` (${dropped} duplicate entr${dropped === 1 ? "y" : "ies"} dropped)` : ""} – not saved yet`);
  });
  $$("[data-notsame]", view).forEach(b => b.onclick = () => {
    const g = dups[+b.dataset.notsame];
    for (let i = 0; i < g.keys.length; i++) for (let j = i + 1; j < g.keys.length; j++) E.notSame.add([g.keys[i], g.keys[j]].sort().join("|"));
    redraw();
  });
  $$("[data-skg]", view).forEach(card => {
    const gi = +card.dataset.skg, g = sak[gi];
    // choosing another spelling to keep suggests it (with register capitals) as the final spelling
    $$(`input[name="skkeep${gi}"]`, card).forEach(rb => rb.onchange = () => { $(`[data-skfinal="${gi}"]`, card).value = rb.dataset.final;
      const c = $(`[data-skm="${gi}"][value="${CSS.escape(rb.value)}"]`, card); if (c) c.checked = true; });
  });
  $$("[data-skmerge]", view).forEach(b => b.onclick = () => {
    const gi = +b.dataset.skmerge, g = sak[gi], r = E.rs.get(g.cid), card = b.closest("[data-skg]");
    const final = norm($(`[data-skfinal="${gi}"]`, card).value);
    if (!final) return toast("Type the final spelling.", "bad");
    const ticked = g.spellings.length > 1 ? $$(`[data-skm="${gi}"]:checked`, card).map(c => c.value) : [g.spellings[0].spelling];
    if (!ticked.length) return toast("Tick the spellings to merge.", "bad");
    for (const sp of ticked) renameSakha(r, sp, final);
    // spellings left unticked are a different Sakha: don't suggest them again with this one
    for (const x of g.spellings) if (!ticked.includes(x.spelling)) E.notSameSakha.add([x.spelling, final].sort().join("|"));
    touch(g.cid); redraw(`${ticked.length > 1 ? `${ticked.length} spellings merged into` : "Sakha now written"} “${final}” – not saved yet`);
  });
  $$("[data-sknot]", view).forEach(b => b.onclick = () => {
    const g = sak[+b.dataset.sknot], sp = g.spellings.map(x => x.spelling);
    for (const x of sp) E.notSameSakha.add(x + "|" + x);   // and leave each spelling as written
    for (let i = 0; i < sp.length; i++) for (let j = i + 1; j < sp.length; j++) E.notSameSakha.add([sp[i], sp[j]].sort().join("|"));
    redraw();
  });
  if ($("#tdAll")) $("#tdAll").onchange = e => $$("[data-nm]", view).forEach(c => (c.checked = e.target.checked));
  if ($("#tdNamesApply")) $("#tdNamesApply").onclick = () => {
    let n = 0;
    for (const c of $$("[data-nm]", view)) { if (!c.checked) continue; const x = names[+c.dataset.nm], to = norm($(`[data-nmto="${c.dataset.nm}"]`, view).value); if (to && to !== x.p.name) { x.p.name = to; touch(x.cid); n++; } }
    redraw(n ? `${n} name${n === 1 ? "" : "s"} tidied – not saved yet` : "Nothing to change");
  };

  $("#tdBack").onclick = async () => {
    if (E.changed.size && !(await confirmBox($("#tdDups"), { title: "Discard your changes?", body: `Changes to ${[...E.changed].map(centreName).join(", ")} are not saved.`, confirmLabel: "Discard", danger: true }))) return;
    E = null; window.onbeforeunload = null; done("");
  };
  $("#tdSave").onclick = async () => {
    if (!E.changed.size) return toast("Nothing to save yet.");
    const block = [...E.changed].flatMap(cid => checkCentre(E.rs.get(cid), config).filter(x => x.block).map(x => `${centreName(cid)}: ${x.msg}`));
    if (block.length) return toast(`Can't save: ${block.slice(0, 2).join("; ")}${block.length > 2 ? "…" : ""}. Fix it under Edit entries.`, "bad");
    const btn = $("#tdSave"); btn.disabled = true; const saved = [];
    try {
      const todo = [...E.changed];
      for (const [n, cid] of todo.entries()) {
        btn.textContent = `Saving ${n + 1} of ${todo.length}…`;
        const r = E.rs.get(cid), { imp, stamp } = await saveOne(ctx, cid, r, E.stamps.get(cid), config);
        D.logAdmin(S.ed, "edit-centre", `${r.centre.name}: names, Sakhas and duplicates tidied on the website (${imp.people.length} people)`);
        E.changed.delete(cid); E.stamps.set(cid, stamp); saved.push(r.centre.name);
      }
      E = null; window.onbeforeunload = null;
      done(`<div class="banner ok"><b>Saved: ${esc(saved.join(", "))}.</b> Build the event lists again (below) so the lists, chest numbers and admit cards use the tidied names.</div>`);
      toast(`${saved.length} Centre${saved.length === 1 ? "" : "s"} saved`, "ok");
    } catch (e) {
      console.warn(e); btn.disabled = false; btn.textContent = "Save changes";
      toast((saved.length ? `Saved ${saved.join(", ")}. Not saved: ` : "") + saveError(e), "bad");
    }
  };
}
