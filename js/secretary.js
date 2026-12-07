// Centre secretaries: their own Centre's entries (changes go to the admins for approval) and, once the admins publish
// them, their own Centre's results. They see nothing of other Centres, marks or the tabulation.

import { $, esc, toast, confirmBox, fmtDate, fmtTime } from "./util.js";
import { startEdit, vEditCentre, editingCentre, stopEdit } from "./entries.js";

const statusBanner = (q, setup) => {
  if (!q) return "";
  const when = q.at ? ` on ${fmtTime(q.at)}` : "";
  if (q.status === "pending") return `<div class="banner warn"><b>Waiting for approval.</b> Your changes were sent${when}. The admins will approve or reject them; until then the Kalamela uses the entries as they were.${q.note ? `<div class="small">Your note: ${esc(q.note)}</div>` : ""}</div>`;
  if (q.status === "approved") return `<div class="banner ok"><b>Approved.</b> Your last changes${when} were approved${q.decidedAt ? ` on ${fmtTime(q.decidedAt)}` : ""} and are now in the entries below.${q.reply ? `<div class="small">${esc(q.reply)}</div>` : ""}</div>`;
  if (q.status === "rejected") return `<div class="banner bad"><b>Not approved.</b> Your changes sent${when} were not accepted${q.decidedAt ? ` (${fmtTime(q.decidedAt)})` : ""}.${q.reply ? `<div><b>Reason:</b> ${esc(q.reply)}</div>` : ""}${setup ? '<div class="small">You can correct them and send again.</div>' : ""}</div>`;
  return "";
};

export function vMyCentre(view, ctx) {
  const { S, cfg, phase, D } = ctx, setup = phase() === "setup", cid = S.myCentre;
  const ed = editingCentre();
  if (ed && ed.request && ed.cid === cid && ed.ed === S.ed && S.centres.has(cid)) {
    view.dataset.keep = "1"; view._refresh = () => {};   // never redraw over unsaved edits
    return vEditCentre(view, ctx, msg => { view.dataset.keep = ""; msgHtml = msg; vMyCentre(view, ctx); window.scrollTo(0, 0); });
  }
  if (ed) stopEdit();
  view.dataset.keep = "";
  if (!cid) { view.innerHTML = `<div class="panel empty"><b>No Centre chosen for you yet</b><span>The Kalamela admin sets which Centre you look after under Team &amp; roles. Ask them, then reload.</span></div>`; return; }
  if (!S.loaded.centres || !S.loaded.participants) { view.innerHTML = `<div class="panel empty"><b>Loading your Centre…</b></div>`; return; }
  const c = S.centres.get(cid);
  if (!c) { view.innerHTML = `<div class="panel empty"><b>Your Centre's form hasn't been received yet</b><span>Once the admins upload your Centre's registration form, your entries appear here for you to check.</span></div>`; return; }
  const q = S.request, pending = q && q.status === "pending";
  const people = [...S.participants.values()].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const issues = (c.issues || []);
  view.innerHTML = `<div class="view">
    <div class="vhead"><div><h2>${esc(c.name)}</h2><p>Your Centre's entries as the Kalamela has them. Check every participant, event and team. To correct something, open the entries, make the change and send it for approval; the admins check it before it is used.</p></div>
      <div class="actions"><button class="btn primary" id="openEd">${setup ? (pending ? "Change the request you sent" : "Check and change entries") : "View entries"}</button>
        ${pending && setup ? '<button class="btn" id="withdraw">Withdraw request</button>' : ""}</div></div>
    <div id="secMsg">${msgHtml}</div>
    ${statusBanner(q, setup)}
    ${setup ? "" : `<div class="banner info">The Kalamela is ${phase() === "live" ? "live" : "over"}: entries can no longer be changed.${pending ? " Your request was not approved before then." : ""}</div>`}
    <div class="tiles">
      <div class="tile"><div class="k">Participants</div><div class="v">${people.length}</div></div>
      <div class="tile"><div class="k">Individual entries</div><div class="v">${(c.entries || []).length}</div></div>
      <div class="tile"><div class="k">Teams</div><div class="v">${(c.teams || []).length}</div></div>
      <div class="tile"><div class="k">Things to check</div><div class="v">${issues.length}</div></div>
    </div>
    ${issues.length ? `<section class="card"><h3>Things to check (${issues.length})</h3><p class="small muted">Found when your form was read. Correct them in the entries and send for approval.</p>
      <div class="issues">${issues.map(x => `<div class="${x.sheet === "Photos" ? "photo" : ""}">${esc(x.sheet)}${x.row ? ` row ${esc(x.row)}` : ""}: ${esc(x.msg)}</div>`).join("")}</div></section>` : ""}
    <section class="card"><h3>Participants (${people.length})</h3><div class="scroll"><table><thead><tr><th>Photo</th><th>Chest</th><th>Name</th><th>Date of birth</th><th>Sakha</th><th>Events</th></tr></thead><tbody>
      ${people.map(p => `<tr><td>${p.photo ? `<img class="thumb" src="${esc(p.photo)}" alt="Photo of ${esc(p.name)}">` : '<span class="chip bad">no photo</span>'}</td><td class="num">${esc(p.chest || "—")}</td><td>${esc(p.name)}</td><td class="nowrap">${p.dob ? esc(fmtDate(p.dob)) : "—"}</td><td>${esc(p.sakha || "")}</td>
        <td class="small">${esc([...(p.events || []), ...(p.teams || []).map(t => t + " (team)")].join(", ") || "—")}</td></tr>`).join("") || '<tr><td colspan="6" class="muted">No participants.</td></tr>'}
    </tbody></table></div></section>
  </div>`;
  msgHtml = "";
  $("#openEd").onclick = () => {
    startEdit(cid, ctx, { request: true, proposal: pending ? q.proposal : null });
    vMyCentre(view, ctx); window.scrollTo(0, 0);
  };
  if ($("#withdraw")) $("#withdraw").onclick = async () => {
    if (!(await confirmBox($("#secMsg"), { title: "Withdraw the changes you sent?", body: "The admins won't see them any more. Your Centre's entries stay as they are.", confirmLabel: "Withdraw", danger: true }))) return;
    D.withdrawRequest(S.ed, cid).then(() => toast("Request withdrawn")).catch(e => toast(e && e.code === "permission-denied" ? "It can't be withdrawn now." : "Couldn't withdraw. Try again.", "bad"));
  };
}
let msgHtml = "";

export function vMyResults(view, ctx) {
  const { S, gl } = ctx, R = S.myResult;
  if (!S.myCentre) { view.innerHTML = `<div class="panel empty"><b>No Centre chosen for you yet</b><span>The Kalamela admin sets which Centre you look after under Team &amp; roles.</span></div>`; return; }
  if (!S.loaded.myResult) { view.innerHTML = `<div class="panel empty"><b>Loading…</b></div>`; return; }
  if (!R) { view.innerHTML = `<div class="panel empty"><b>Results are not published yet</b><span>Your Centre's results appear here once the admins publish the results for everyone.</span></div>`; return; }
  const ind = R.rows || [], team = R.teams || [];
  const placeChip = p => p ? `<span class="pill ${p === "1st" ? "s-ready" : "s-verify"}">${esc(p)}</span>` : "";
  view.innerHTML = `<div class="view">
    <div class="vhead"><div><h2>${esc(R.centre || "")} – results</h2><p>Published by the Kalamela admins${R.publishedAt ? ` on ${esc(fmtTime(R.publishedAt))}` : ""}. Only announced results are included${R.pendingEvents ? ` (${R.pendingEvents} event${R.pendingEvents === 1 ? " is" : "s are"} not announced yet)` : ""}.</p></div>
      <div class="actions"><button class="btn" onclick="window.print()">Print</button></div></div>
    <div class="tiles">
      <div class="tile"><div class="k">Centre points</div><div class="v">${esc(R.points ?? 0)}</div></div>
      <div class="tile"><div class="k">Position</div><div class="v">${R.rank ? esc(R.rank) : "—"}${R.ofCentres ? ` <small>of ${esc(R.ofCentres)}</small>` : ""}</div></div>
      <div class="tile"><div class="k">Individual points</div><div class="v">${esc(R.ind ?? 0)}</div></div>
      <div class="tile"><div class="k">Team points</div><div class="v">${esc(R.team ?? 0)}</div></div>
    </div>
    <section class="card"><h3>Individual events</h3><div class="scroll"><table><thead><tr><th>Event</th><th>Group</th><th>Chest</th><th>Name</th><th class="c">Score %</th><th>Place</th><th class="c">Points</th></tr></thead><tbody>
      ${ind.map(x => `<tr><td>${esc(x.event)}</td><td>${esc(gl(x.grp))}</td><td class="num">${esc(x.chest)}</td><td>${esc(x.name)}</td><td class="c num">${x.absent ? "Absent" : x.pct == null ? "—" : esc(x.pct)}</td><td>${placeChip(x.pos)}</td><td class="c num">${x.pts || ""}</td></tr>`).join("") || '<tr><td colspan="7" class="muted">No announced results yet.</td></tr>'}
    </tbody></table></div></section>
    <section class="card"><h3>Team events</h3><div class="scroll"><table><thead><tr><th>Event</th><th>Team</th><th class="c">Score %</th><th>Place</th><th class="c">Points</th></tr></thead><tbody>
      ${team.map(x => `<tr><td>${esc(x.event)}</td><td>${esc(x.name)}</td><td class="c num">${x.absent ? "Absent" : x.pct == null ? "—" : esc(x.pct)}</td><td>${placeChip(x.pos)}</td><td class="c num">${x.pts || ""}</td></tr>`).join("") || '<tr><td colspan="5" class="muted">No announced team results yet.</td></tr>'}
    </tbody></table></div></section>
    ${(R.awards || []).length ? `<section class="card"><h3>Kalaprathibha / Kalathilakam</h3>${R.awards.map(a => `<p><b>${esc(a.title)}</b>: ${esc(a.name)} (${esc(a.pts)} points)</p>`).join("")}</section>` : ""}
  </div>`;
}

/**
 * Results for Centre secretaries, one document per Centre with only that Centre's results. Only announced (locked)
 * events count, so a secretary never sees a result before it is announced. Map cid → document.
 */
export function centreResultDocs(R, centres, config) {
  const byName = new Map([...centres].map(([id, c]) => [c.name, id]));
  const docs = new Map([...centres].map(([id, c]) => [id, { centre: c.name, rows: [], teams: [], ind: 0, team: 0, points: 0, awards: [] }]));
  let pending = 0;
  const people = new Map();
  for (const e of R.events) {
    if (!e.lock) { pending++; continue; }
    for (const r of e.rows) {
      const cid = byName.get(r.e.centre), d = cid && docs.get(cid); if (!d) continue;
      const pos = r.pos === "TIE" ? "" : r.pos || "";
      const item = { event: e.ev, grp: e.grp, chest: String(r.e.id ?? ""), name: r.e.name || "", pos, pts: r.pts || 0, pct: r.pct ?? null, absent: r.att !== "Present" };
      if (e.grp === "op") { d.teams.push(item); d.team += item.pts; }
      else {
        d.rows.push(item); d.ind += item.pts;
        const k = item.chest; if (!people.has(k)) people.set(k, { name: item.name, gender: r.e.gender || "", cid, pts: 0 });
        people.get(k).pts += item.pts;
      }
    }
  }
  for (const d of docs.values()) d.points = d.ind + d.team;
  const list = [...docs.values()];
  for (const d of list) { d.rank = 1 + list.filter(o => o.points > d.points).length; d.ofCentres = list.length; d.pendingEvents = pending; }
  // Kalaprathibha / Kalathilakam (individual points, announced events only; a tie is for the committee, so not shown)
  const minPts = Number(config.awardMinPoints ?? 13);
  for (const [g, title] of [["Male", "Kalaprathibha"], ["Female", "Kalathilakam"]]) {
    const ps = [...people.values()].filter(p => p.gender === g).sort((a, b) => b.pts - a.pts);
    if (ps[0] && ps[0].pts >= minPts && !(ps[1] && ps[1].pts === ps[0].pts)) docs.get(ps[0].cid).awards.push({ title, name: ps[0].name, pts: ps[0].pts });
  }
  const order = (a, b) => a.event.localeCompare(b.event) || String(a.grp).localeCompare(String(b.grp)) || (a.pos || "9").localeCompare(b.pos || "9") || a.name.localeCompare(b.name);
  for (const d of docs.values()) { d.rows.sort(order); d.teams.sort(order); }
  return docs;
}
