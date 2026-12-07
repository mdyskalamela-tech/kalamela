// Admin screens: Centre forms, participants & admit cards, rules, years, team & roles, backup & audit.
// Each function receives the view element and a context object from app.js.

import { LOGO_JPEG } from "./logo.js";
import { $, $$, esc, toast, fmtDate, fmtTime, downloadXlsx, downloadText, makeThumb, confirmBox } from "./util.js";
import { slug, listKey, eventIndex, eventDef, LETTERS } from "./compute.js";
import { readCentreForm } from "./importer.js";
import { startEdit, vEditCentre, startEventEdit, vEditEvent, startReview, vReviewRequest, editingCentre, stopEdit } from "./entries.js";
import { DEFAULT_CONFIG } from "./defaults.js";
import { SITE_NAME, ORG_NAME } from "./config.js";
import { centreListData, centreListsPdf, centreListsXlsx, fileSafe } from "./exports.js";

const clone = o => JSON.parse(JSON.stringify(o));
const phaseName = p => ({ setup: "Setting up", live: "Live", archived: "Archived" }[p] || p);
const fail = e => { console.error(e); toast(e && e.code === "permission-denied" ? "Not allowed: check your role and the year's phase." : (e && e.message) || "Something went wrong. Try again.", "bad"); };

// ================================================================ CENTRE FORMS
let pending = [];   // parsed forms waiting to be saved
let buildMsg = "", editMsg = "";
const tn = { dirty: false, vals: {} };   // team chest numbers being edited
const ms = t => (t && typeof t.toMillis === "function" ? t.toMillis() : t ? Date.parse(t) || 0 : 0);
export function vCentres(view, ctx) {
  const { S, cfg, phase, D } = ctx;
  ctx.watchPeople();
  const setup = phase() === "setup", isAdmin = ctx.can.admin();
  if (tn.ed !== S.ed) { tn.ed = S.ed; tn.dirty = false; tn.vals = {}; }
  // editing one Centre's entries: the editor takes over this screen until it is saved or closed
  const ed = editingCentre();
  if (ed && (ed.ed !== S.ed || (ed.mode === "centre" && !S.centres.has(ed.cid)))) stopEdit();
  else if (ed) {
    view.dataset.keep = "1"; view._refresh = () => {};   // never redraw over unsaved edits
    const back = msg => { editMsg = msg; window.scrollTo(0, 0); vCentres(view, ctx); };
    const x = { ...ctx, centreDocs };
    return ed.mode === "event" ? vEditEvent(view, x, back) : ed.mode === "review" ? vReviewRequest(view, x, back) : vEditCentre(view, x, back);
  }
  view.dataset.keep = "1";
  view.innerHTML = `<div class="view">
    <div class="vhead"><div><h2>Centre forms</h2><p>${isAdmin ? "Upload each Centre's filled Excel form. The site checks it against this year's rules, keeps the photos, and lists anything the Centre must fix. Uploading a Centre again replaces its earlier form. " : ""}To correct entries on the website, use Edit entries next to a Centre (it also finds duplicate people, corrects Sakha names and cleans details), or Edit by event to go through every Centre's entries one event at a time. Save, then build the event lists again.</p></div></div>
    ${setup ? "" : `<div class="banner info">This year is ${esc(phaseName(phase()))}. Centre forms and event lists are locked. To change them, switch the year back to Setting up under Years.</div>`}
    <div id="editMsg">${editMsg}</div>
    <div id="reqBox"></div>
    ${isAdmin ? `<section class="card"><h3>1. Upload Centre forms</h3>
      <p>Choose one or several .xlsx files. Nothing is saved until you press Save for each Centre.</p>
      <input type="file" id="cf" accept=".xlsx" multiple aria-label="Centre forms (.xlsx)" ${setup ? "" : "disabled"}>
      <div id="pending" style="display:grid;gap:10px"></div></section>` : `<div id="pending" hidden></div>`}
    <section class="card"><div class="ce-h"><h3>${isAdmin ? "2. " : ""}Centres received</h3><span class="actions"><button class="btn" id="byEvent" disabled>${setup ? "Edit by event" : "View by event"}</button></span></div><div id="centresTable"></div></section>
    <section class="card"><h3>Team chest numbers (drawn by lot)</h3><div id="teamNoBox"></div></section>
    <section class="card"><h3>${isAdmin ? "3. " : ""}Build event lists and chest numbers</h3>
      <p>Run this after all Centre forms are in. Group chest numbers start at 1001, 2001… in Centre, Sakha and name order. Numbers already given are kept if you build again, so printed admit cards stay valid.</p>
      <div id="buildBox"></div></section></div>`;
  if ($("#cf")) $("#cf").onchange = async ev => {
    const files = [...ev.target.files]; ev.target.value = "";
    for (const f of files) {
      try {
        const buf = new Uint8Array(await f.arrayBuffer());
        const r = await readCentreForm(buf, f.name, cfg(), { XLSX: window.XLSX, JSZip: window.JSZip });
        pending = pending.filter(p => p.centre.name !== r.centre.name); pending.push(r);
      } catch (e) { pending.push({ error: e.message, file: f.name }); }
    }
    drawPending();
  };
  function drawPending() {
    $("#pending").innerHTML = pending.map((r, i) => r.error
      ? `<div class="banner bad">${esc(r.file)}: ${esc(r.error)} <button class="btn" data-drop="${i}">Dismiss</button></div>`
      : `<div class="evcard"><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between">
          <div><b>${esc(r.centre.name)}</b> <span class="muted small">${esc(r.centre.file)}</span><div class="small muted">${r.people.length} people · ${r.entries.length} individual entries · ${r.teams.length} teams · ${r.people.filter(p => p.photo).length} photos · ${r.centre.sakhaCount ? `Shakhas in the Centre: ${r.centre.sakhaCount} · ` : ""}Sakhas: ${esc(r.centre.sakhas.join(", "))}</div></div>
          <div style="display:flex;gap:8px"><button class="btn primary" data-save="${i}" ${setup ? "" : "disabled"}>Save ${esc(r.centre.name)}</button><button class="btn" data-drop="${i}">Discard</button></div></div>
        ${r.issues.length ? `<div class="issues">${r.issues.map(x => `<div class="${x.sheet === "Photos" ? "photo" : ""}">${esc(x.sheet)}${x.row ? " row " + esc(x.row) : ""}: ${esc(x.msg)}</div>`).join("")}</div>
          <p class="small muted">${r.issues.length} issue(s). You can still save; ask the Centre to fix the form and upload it again.</p>` : `<div class="banner ok small">No problems found.</div>`}</div>`).join("");
    $$("[data-drop]", $("#pending")).forEach(b => b.onclick = () => { pending.splice(Number(b.dataset.drop), 1); drawPending(); });
    $$("[data-save]", $("#pending")).forEach(b => b.onclick = async () => {
      const r = pending[Number(b.dataset.save)]; b.disabled = true; b.textContent = "Saving…";
      try { await saveCentre(r); pending = pending.filter(x => x !== r); drawPending(); toast(`${r.centre.name} saved`); }
      catch (e) { fail(e); b.disabled = false; b.textContent = `Save ${r.centre.name}`; }
    });
  }
  async function saveCentre(r) {
    const { cid, centreDoc, participants } = await centreDocs(r, S.participants, makeThumb);
    await D.importCentre(S.ed, cid, centreDoc, participants);
    D.logAdmin(S.ed, "import", `${r.centre.name}: ${r.people.length} people, ${r.entries.length} entries, ${r.teams.length} teams`);
  }
  function drawTable() {
    const cs = [...S.centres.entries()].map(([id, c]) => [id, { ...c, __id: id }]).sort((a, b) => a[1].name.localeCompare(b[1].name)), fees = cfg().fees || {};
    const sakhasOf = c => (c.sakhaCount != null && c.sakhaCount > 0 ? c.sakhaCount : (c.sakhas?.length || 0));   // registration form: "Total number of Shakhas" on its Declaration
    const reg = c => (c.entries?.length || 0) * (fees.individual || 0) + (c.teams?.length || 0) * (fees.team || 0) + sakhasOf(c) * (fees.sakha || 0);
    const foodAmt = c => (c.food?.total || 0) * (fees.food || 0);
    const due = c => reg(c) + foodAmt(c);
    const paidOf = c => Number(S.payments.get(c.__id)?.amount || 0);
    const tot = cs.reduce((a, [, c]) => ({ p: a.p + (c.counts?.people || 0), e: a.e + (c.entries?.length || 0), t: a.t + (c.teams?.length || 0), f: a.f + (c.food?.total || 0), r: a.r + reg(c), fa: a.fa + foodAmt(c), d: a.d + due(c), paid: a.paid + paidOf(c) }), { p: 0, e: 0, t: 0, f: 0, r: 0, fa: 0, d: 0, paid: 0 });
    // the website's count against the totals printed on the Centre's own form
    const formDiff = c => { const f = c.formFees; if (!f) return ""; const out = [];
      if (f.reg != null && f.reg !== reg(c)) out.push(`registration Rs. ${reg(c)} here, Rs. ${f.reg} on the form`);
      if (f.food != null && f.food !== foodAmt(c)) out.push(`food Rs. ${foodAmt(c)} here, Rs. ${f.food} on the form`);
      return out.join("; "); };
    const feeBreakdown = c => {
      const ne = c.entries?.length || 0, nt = c.teams?.length || 0, ns = sakhasOf(c), nf = c.food?.total || 0, f = c.formFees || {};
      const fromDecl = c.sakhaCount != null && c.sakhaCount > 0;
      const line = (what, n, rate, note = "") => `<tr><td>${what}${note ? `<div class="small muted">${note}</div>` : ""}</td><td class="c num">${n}</td><td class="c num">× ${rate}</td><td class="c num"><b>${n * rate}</b></td></tr>`;
      return `<div class="fee-box"><table class="fee-tbl"><thead><tr><th>Item</th><th class="c">Count</th><th class="c">Rate (Rs.)</th><th class="c">Amount (Rs.)</th></tr></thead><tbody>
        ${line("Individual events (per participant, per event)", ne, fees.individual || 0, "Every 1st and 2nd place entry in the Individuals sheets")}
        ${line("Team events (per team)", nt, fees.team || 0)}
        ${line("Shakha Vihitham (per Shakha)", ns, fees.sakha || 0, fromDecl ? "“Total number of Shakhas” on the form's Declaration" : `The Declaration has no number of Shakhas, so the ${ns} Sakha name${ns === 1 ? "" : "s"} used in the form are counted – correct them under Edit entries → Tidy up`)}
        <tr class="fee-sub"><td colspan="3">Registration fees${f.reg != null ? ` <span class="small muted">(form shows Rs. ${f.reg})</span>` : ""}</td><td class="c num"><b>${reg(c)}</b></td></tr>
        ${line("Food: participants + guests", nf, fees.food || 0, c.food?.dinner ? `Dinner for ${c.food.dinner} is charged separately, as intimated` : "")}
        <tr class="fee-sub"><td colspan="3">Total due${f.food != null ? ` <span class="small muted">(form food Rs. ${f.food})</span>` : ""}</td><td class="c num"><b>${due(c)}</b></td></tr>
        </tbody></table>
        ${formDiff(c) ? `<p class="small warn-text">Different from the Centre's form: ${esc(formDiff(c))}.${c.editedOnSite ? " This Centre was edited on the website (entries added, removed or merged), so the counts may have changed since the form." : " Check the counts above against the form; an entry the website could not read is listed under Issues."}</p>` : ""}</div>`;
    };
    const el = $("#centresTable"); if (!el) return;
    const pend = [...(S.requests || new Map()).entries()].filter(([id, q]) => q.status === "pending" && S.centres.has(id));
    const rb = $("#reqBox");
    if (rb) rb.innerHTML = pend.length ? `<div class="banner warn" style="display:grid;gap:6px"><div><b>${pend.length} Centre secretar${pend.length === 1 ? "y has" : "ies have"} sent changes for approval.</b> Check each and approve or reject it.</div>
      ${pend.map(([id, q]) => `<div class="small">${esc(S.centres.get(id).name)} – ${esc(q.name || q.by)}${q.at ? `, ${esc(fmtTime(q.at))}` : ""} <button class="btn" data-review="${esc(id)}" style="padding:2px 8px">Review</button></div>`).join("")}</div>` : "";
    if (rb) $$("[data-review]", rb).forEach(b => b.onclick = () => { editMsg = ""; startReview(b.dataset.review, ctx); vCentres(view, ctx); window.scrollTo(0, 0); });
    const be = $("#byEvent");
    if (be) { be.disabled = !(cs.length && S.loaded.participants); be.onclick = () => { if (!S.loaded.participants) return; editMsg = ""; startEventEdit(ctx); vCentres(view, ctx); window.scrollTo(0, 0); }; }
    if (!cs.length) { el.innerHTML = `<p>No Centre forms saved yet.</p>`; return; }
    el.innerHTML = `<div class="scroll"><table><thead><tr><th>Centre</th><th>Saved</th><th class="c">People</th><th class="c">Entries</th><th class="c">Teams</th><th class="c">Photos</th><th class="c">Issues</th><th class="c">Food</th><th class="c">Due (Rs.)</th><th>Paid (Rs.)</th><th class="c">Balance</th><th></th></tr></thead><tbody>
      ${cs.map(([id, c]) => `<tr data-id="${esc(id)}"><td><b>${esc(c.name)}</b><div class="small muted">${esc(c.file || "")}</div></td><td class="small">${esc(fmtTime(c.importedAt))}</td>
        <td class="c num">${c.counts?.people ?? ""}</td><td class="c num">${c.entries?.length ?? ""}</td><td class="c num">${c.teams?.length ?? ""}</td><td class="c num">${c.counts?.photos ?? ""}</td>
        <td class="c">${c.issues?.length ? `<button class="btn" data-iss="${esc(id)}" style="padding:2px 8px">${c.issues.length}</button>` : '<span class="chip ok">0</span>'}</td>
        <td class="c num">${c.food?.total || 0}</td><td class="c num"><button class="linkbtn" data-fee="${esc(id)}" aria-expanded="false" title="Show how this is worked out">${due(c)}</button>${formDiff(c) ? ` <span class="chip warn" title="${esc(formDiff(c))}">≠ form</span>` : ""}</td>
        <td><input class="in" data-paid="${esc(id)}" size="7" inputmode="numeric" value="${esc(S.payments.get(id)?.amount ?? "")}" aria-label="Paid by ${esc(c.name)}" ${phase() === "archived" || !isAdmin ? "disabled" : ""}></td>
        <td class="c num ${due(c) - paidOf(c) > 0 ? "bad-text" : ""}">${S.payments.has(id) ? due(c) - paidOf(c) : ""}</td>
        <td class="nowrap">${S.requests?.get(id)?.status === "pending" ? '<span class="chip warn small" title="The Centre secretary sent changes for approval">changes to approve</span> ' : ""}${c.editedOnSite ? '<span class="chip small" title="Last saved from the website editor">edited</span> ' : ""}<button class="btn" data-edit="${esc(id)}" style="padding:2px 8px" ${S.loaded.participants ? "" : "disabled"}>${setup ? "Edit entries" : "View entries"}</button>${setup && isAdmin ? ` <button class="btn danger" data-rm="${esc(id)}" style="padding:2px 8px">Remove</button>` : ""}</td></tr>
        <tr data-feerow="${esc(id)}" hidden><td colspan="12">${feeBreakdown(c)}</td></tr>
        <tr data-issrow="${esc(id)}" hidden><td colspan="12"><div class="issues">${(c.issues || []).map(x => `<div class="${x.sheet === "Photos" ? "photo" : ""}">${esc(x.sheet)}${x.row ? " row " + esc(x.row) : ""}: ${esc(x.msg)}</div>`).join("")}</div></td></tr>`).join("")}
      <tr><td><b>Total</b></td><td></td><td class="c num"><b>${tot.p}</b></td><td class="c num"><b>${tot.e}</b></td><td class="c num"><b>${tot.t}</b></td><td></td><td></td><td class="c num"><b>${tot.f}</b></td><td class="c num"><b>${tot.d}</b><div class="small muted">fees ${tot.r} + food ${tot.fa}</div></td><td class="num"><b>${tot.paid}</b></td><td class="c num"><b>${tot.d - tot.paid}</b></td><td></td></tr>
      </tbody></table></div><p class="small muted">Due = individual entries × Rs. ${fees.individual || 0} + teams × Rs. ${fees.team || 0} + Shakhas × Rs. ${fees.sakha || 0} (Shakha Vihitham) + food headcount × Rs. ${fees.food || 0}. Dinner (Pune, Gujarat, Goa) is charged as intimated and is not included. The rates come from Settings → Rules. Click an amount to see how it is worked out; <span class="chip warn">≠ form</span> means the Centre's own form shows a different total.</p>`;
    $$("[data-edit]", el).forEach(b => b.onclick = () => { if (!S.loaded.participants) return; editMsg = ""; startEdit(b.dataset.edit, ctx); vCentres(view, ctx); window.scrollTo(0, 0); });
    $$("[data-iss]", el).forEach(b => b.onclick = () => { const r = $(`[data-issrow="${CSS.escape(b.dataset.iss)}"]`, el); r.hidden = !r.hidden; });
    $$("[data-fee]", el).forEach(b => b.onclick = () => { const r = $(`[data-feerow="${CSS.escape(b.dataset.fee)}"]`, el); r.hidden = !r.hidden; b.setAttribute("aria-expanded", String(!r.hidden)); });
    $$("[data-paid]", el).forEach(i => i.onchange = () => D.savePayment(S.ed, i.dataset.paid, { amount: Number(i.value) || 0 }).then(() => toast("Payment saved")).catch(fail));
    $$("[data-rm]", el).forEach(b => b.onclick = async () => {
      const c = S.centres.get(b.dataset.rm);
      if (await confirmBox($("#centresTable"), { title: `Remove ${c.name}?`, body: "Its participants are removed too. Event lists change only when you build them again.", confirmLabel: "Remove", danger: true })) {
        try { await D.removeCentre(S.ed, b.dataset.rm); D.logAdmin(S.ed, "remove-centre", c.name); toast("Removed"); } catch (e) { fail(e); }
      }
    });
  }
  function drawBuild() {
    const el = $("#buildBox"); if (!el) return;
    const built = S.edition?.listsBuiltAt || [...S.lists.values()].map(L => L.builtAt).filter(Boolean).sort().pop();
    const changed = built ? [...S.centres.values()].filter(c => ms(c.importedAt) > ms(built) + 1000).map(c => c.name).sort() : [];
    el.innerHTML = `${changed.length ? `<div class="banner warn"><b>${changed.length} Centre${changed.length === 1 ? " was" : "s were"} changed after the lists were last built</b> (${esc(changed.join(", "))}). Build again so the event lists, chest numbers and admit cards include the changes.</div>` : ""}
      <p>${built ? `Last built ${esc(fmtTime(built))}: <b>${S.lists.size}</b> event lists.` : "Not built yet."} Centres saved: <b>${S.centres.size}</b>.</p>
      <div><button class="btn primary" id="build" ${setup && S.centres.size && S.loaded.participants ? "" : "disabled"}>${built ? "Rebuild event lists" : "Build event lists and chest numbers"}</button></div><div id="buildOut" class="small">${buildMsg}</div>`;
    $("#build").onclick = async () => {
      const missing = teamSakhas(S.centres).filter(x => !S.teamNos?.nos?.[x.key]?.no).length;
      if (missing && !(await confirmBox(el, { title: `${missing} Sakha${missing === 1 ? " has" : "s have"} no team chest number`, body: "Their teams won't be in the event lists until lots are drawn (Team chest numbers, above) and the lists are built again.", confirmLabel: "Build without them", danger: true }))) return;
      if (S.marks.size && !(await confirmBox(el, { title: "Marks already exist", body: `${S.marks.size} entries have marks. Rebuilding keeps chest numbers, but entries removed from Centre forms will drop out of the results.`, confirmLabel: "Rebuild anyway", danger: true }))) return;
      const out = $("#buildOut"); buildMsg = ""; out.textContent = "Building…";
      try {
        const b = buildLists(cfg(), S.centres, S.participants, S.teamNos?.nos || {}), at = new Date().toISOString();
        for (const L of b.lists) L.builtAt = at;
        const remove = [...S.lists.keys()].filter(k => !b.lists.some(L => L.key === k));
        await D.writeBuild(S.ed, b.chestUpdates, b.lists, remove);
        try { await D.updateEdition(S.ed, { listsBuiltAt: at }); } catch (e) { console.warn("Couldn't record the build time on the year", e); }
        D.logAdmin(S.ed, "build", `${b.lists.length} lists, ${b.chestUpdates.length} new chest numbers`);
        buildMsg = `<div class="banner ok">Built ${b.lists.length} event lists. ${b.chestUpdates.length} new chest numbers given.</div>${b.warnings.length ? `<div class="issues">${b.warnings.map(w => `<div>${esc(w)}</div>`).join("")}</div>` : ""}`;
        const o2 = $("#buildOut"); if (o2) o2.innerHTML = buildMsg;
      } catch (e) { out.textContent = ""; fail(e); }
    };
  }
  // the year can arrive (or change phase) after this screen was drawn: then draw it again, else just refresh the live parts
  const drawnFor = `${S.ed}|${phase()}|${S.role}`;
  view._refresh = () => { if (`${S.ed}|${phase()}|${S.role}` !== drawnFor) return vCentres(view, ctx); drawTable(); drawBuild(); if (!tn.dirty) drawTeamNos(); };
  drawPending(); drawTable(); drawBuild(); drawTeamNos();

  // ---------------- team chest numbers: one per Sakha, drawn by lot (on the website or in the hall and typed in)
  function drawTeamNos() {
    const el = $("#teamNoBox"); if (!el) return;
    const saved = S.teamNos?.nos || {}, rows = teamSakhas(S.centres);
    if (!tn.dirty) tn.vals = Object.fromEntries(rows.map(x => [x.key, saved[x.key]?.no ? String(saved[x.key].no) : ""]));
    const orphans = Object.entries(saved).filter(([k]) => !rows.some(x => x.key === k));
    const n = rows.filter(x => tn.vals[x.key]).length;
    const noSakha = [...S.centres.values()].flatMap(c => (c.teams || []).filter(t => !t.sakha).map(t => `${t.event} (${t.pos}, ${c.name})`));
    rows.sort((a, b) => (Number(tn.vals[a.key]) || 9999) - (Number(tn.vals[b.key]) || 9999) || a.centre.localeCompare(b.centre) || a.sakha.localeCompare(b.sakha));
    el.innerHTML = `<p class="small">Every Sakha (church) with a team gets one team chest number by lot, and keeps it for all its team events. Draw the lots here, or draw them in the hall and type the numbers in. Correct Sakha names first (Edit entries → Tidy up): a Sakha written two ways counts as two.</p>
      ${!rows.length ? '<p class="muted">No teams in the Centre forms yet.</p>' : `
      <p><b>${n}</b> of <b>${rows.length}</b> Sakhas have a number${tn.dirty ? ' · <span class="warn-text">not saved yet</span>' : ""}.</p>
      <div class="scroll"><table class="tn-table"><thead><tr><th>Team chest no.</th><th>Sakha</th><th>Centre</th><th>Team events</th></tr></thead><tbody>
      ${rows.map(x => `<tr><td><input class="in tn-no" data-tn="${esc(x.key)}" inputmode="numeric" maxlength="3" value="${esc(tn.vals[x.key] || "")}" ${setup ? "" : "disabled"} aria-label="Team chest number of ${esc(x.sakha)}"></td><td>${esc(x.sakha)}</td><td>${esc(x.centre)}</td><td class="small">${esc(x.events.join(", "))}</td></tr>`).join("")}
      </tbody></table></div>
      ${noSakha.length ? `<p class="small warn-text">${noSakha.length} team${noSakha.length === 1 ? " has" : "s have"} no Sakha, so ${noSakha.length === 1 ? "it can't" : "they can't"} get a team number or be in the event lists until the Sakha is filled in (Edit entries for that Centre): ${esc(noSakha.join("; "))}.</p>` : ""}
      ${orphans.length ? `<p class="small muted">Numbers kept for Sakhas that no longer have teams (or are now written differently), removed when you save: ${orphans.map(([, v]) => `${esc(v.sakha)} (${esc(v.centre)}) – ${esc(v.no)}`).join("; ")}.</p>` : ""}
      ${setup ? `<div class="actions"><button class="btn" id="tnDraw" ${rows.some(x => !tn.vals[x.key]) ? "" : "disabled"}>Draw lots for Sakhas without a number</button>
        <button class="btn" id="tnRedraw" ${n ? "" : "disabled"}>Draw all again</button>
        <button class="btn primary" id="tnSave" ${tn.dirty ? "" : "disabled"}>Save team numbers</button>${tn.dirty ? ' <button class="btn" id="tnUndo">Undo</button>' : ""}</div>` : '<p class="small muted">Locked: the year is not being set up.</p>'}`}`;
    const bump = () => { tn.dirty = true; drawTeamNos(); };
    $$("[data-tn]", el).forEach(i => i.onchange = () => { tn.vals[i.dataset.tn] = i.value.replace(/\D/g, ""); bump(); });
    const draw = keys => {
      const used = new Set(rows.filter(x => tn.vals[x.key] && !keys.includes(x.key)).map(x => Number(tn.vals[x.key])));
      const free = []; for (let k = 1; free.length < keys.length; k++) if (!used.has(k)) free.push(k);
      // a fair shuffle (Fisher–Yates with the browser's cryptographic random numbers)
      const rnd = new Uint32Array(free.length); crypto.getRandomValues(rnd);
      for (let i = free.length - 1; i > 0; i--) { const j = rnd[i] % (i + 1); [free[i], free[j]] = [free[j], free[i]]; }
      keys.forEach((k, i) => { tn.vals[k] = String(free[i]); });
      bump();
    };
    if ($("#tnDraw")) $("#tnDraw").onclick = () => draw(rows.filter(x => !tn.vals[x.key]).map(x => x.key));
    if ($("#tnRedraw")) $("#tnRedraw").onclick = async () => {
      if (!(await confirmBox(el, { title: "Draw every team number again?", body: "All Sakhas get new numbers. If lists are already built or printed, the team numbers on them change when you save and build again.", confirmLabel: "Draw all again", danger: true }))) return;
      draw(rows.map(x => x.key));
    };
    if ($("#tnUndo")) $("#tnUndo").onclick = () => { tn.dirty = false; drawTeamNos(); };
    if ($("#tnSave")) $("#tnSave").onclick = async () => {
      const nums = rows.filter(x => tn.vals[x.key]).map(x => Number(tn.vals[x.key]));
      if (nums.some(v => !Number.isInteger(v) || v < 1 || v > 999)) return toast("Team numbers must be whole numbers from 1 to 999.", "bad");
      const dup = nums.find((v, i) => nums.indexOf(v) !== i);
      if (dup) return toast(`Team number ${dup} is given to two Sakhas. Each Sakha needs its own number.`, "bad");
      const nos = Object.fromEntries(rows.filter(x => tn.vals[x.key]).map(x => [x.key, { no: Number(tn.vals[x.key]), centre: x.centre, sakha: x.sakha }]));
      try {
        await D.saveTeamNos(S.ed, nos);
        D.logAdmin(S.ed, "team-numbers", `${Object.keys(nos).length} team chest numbers saved`);
        tn.dirty = false; toast("Team numbers saved. Build the event lists again to use them.", "ok"); drawTeamNos();
      } catch (e) { fail(e); }
    };
  }
}

/** Turn one parsed Centre form into the documents to save. Keeps chest numbers and photos already saved for the same person. */
export async function centreDocs(r, existing, thumb) {
  const cid = slug(r.centre.name), pidOf = {}, participants = [];
  for (const p of r.people) {
    const pid = `${cid}~${slug(p.name)}~${p.dob || "nodob"}`; pidOf[p.key] = pid;
    // the same person saved before: same id, or (edited on the website) the id they had before their name or date of birth was corrected
    const old = existing.get(pid) || (p.oldPid && existing.get(p.oldPid)) || null;
    const photo = p.photo ? (p.photo.url || (thumb ? await thumb(p.photo.data, p.photo.ext) : "")) : (old && old.photo) || "";
    // a chest number stays with the person while they stay in the same age group (numbers are 1001…, 2001… per group)
    const keepChest = old && old.chest && (!old.group || old.group === p.group);
    participants.push({ pid, centreId: cid, centre: r.centre.name, name: p.name, gender: p.keepGender ? (p.gender || "") : p.gender || (old && old.gender) || "", dob: p.dob, group: p.group, sakha: p.sakha,
      membership: p.membership, phone: p.phone, photo, ...(keepChest ? { chest: old.chest } : {}),
      events: r.entries.filter(e => e.pkey === p.key).map(e => e.event), teams: r.teams.filter(t => t.members.some(m => m.pkey === p.key)).map(t => t.event) });
  }
  const centreDoc = { ...r.centre, entries: r.entries.map(e => ({ event: e.event, group: e.group, pos: e.pos, pid: pidOf[e.pkey] })),
    teams: r.teams.map(t => ({ event: t.event, pos: t.pos, sakha: t.sakha, notes: t.notes, members: t.members.map(m => ({ pid: pidOf[m.pkey], role: m.role })) })),
    issues: r.issues.slice(0, 300), counts: { people: r.people.length, entries: r.entries.length, teams: r.teams.length, photos: participants.filter(p => p.photo).length } };
  return { cid, centreDoc, participants };
}

/** Chest numbers + event lists from the saved Centre forms. Pure: returns what to write. */
/** One team chest number per Sakha (church), drawn by lot: the key that number is kept under. */
export const teamKey = (centre, sakha) => `${String(centre || "").trim()}|${String(sakha || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}`;
/** Every Sakha that has at least one team, with its team events: [{ key, centre, sakha, events: [...] }]. */
export function teamSakhas(centres) {
  const m = new Map();
  for (const [, c] of centres) for (const t of c.teams || []) {
    if (!t.sakha) continue;
    const k = teamKey(c.name, t.sakha);
    if (!m.has(k)) m.set(k, { key: k, centre: c.name, sakha: t.sakha, events: [] });
    m.get(k).events.push(t.event);
  }
  return [...m.values()].sort((a, b) => a.centre.localeCompare(b.centre) || a.sakha.localeCompare(b.sakha));
}
export function buildLists(config, centres, participants, teamNos = {}) {
  const warnings = [], chestUpdates = [], chestOf = new Map();
  const groups = config.groups || [];
  for (const [i, g] of groups.entries()) {
    const base = 1000 * (i + 1);
    const inGroup = [...participants.entries()].filter(([, p]) => p.group === g.code);
    let next = Math.max(base, ...inGroup.map(([, p]) => Number(p.chest) || 0)) + 1;
    for (const [pid, p] of inGroup) if (p.chest) chestOf.set(pid, p.chest);
    const fresh = inGroup.filter(([, p]) => !p.chest).sort(([, a], [, b]) => (a.centre || "").localeCompare(b.centre || "") || (a.sakha || "").localeCompare(b.sakha || "") || a.name.localeCompare(b.name));
    for (const [pid] of fresh) { chestOf.set(pid, next); chestUpdates.push([pid, next]); next++; }
  }
  for (const [, p] of participants) if (!groups.some(g => g.code === p.group)) warnings.push(`${p.name} (${p.centre}): no valid age group, so no chest number`);
  const lists = new Map();
  const listFor = (ev, grp) => {
    const key = listKey(config, ev, grp);
    if (!lists.has(key)) { const i = eventIndex(config, ev); lists.set(key, { key, ev, grp, order: i >= 0 ? i : 900, entries: [] }); }
    return lists.get(key);
  };
  for (const [, c] of centres) {
    for (const e of c.entries || []) {
      const p = participants.get(e.pid);
      if (!p) { warnings.push(`${c.name}: an entry for ${e.event} has no participant record – upload the form again`); continue; }
      if (!eventDef(config, e.event)) warnings.push(`${c.name}: "${e.event}" is not in this year's rules`);
      const ch = chestOf.get(e.pid); if (!ch) continue;
      listFor(e.event, e.group).entries.push({ eid: `${listKey(config, e.event, e.group)}__${ch}`, id: String(ch), pid: e.pid, name: p.name, gender: p.gender || "", sakha: p.sakha || "", centre: c.name, pos: e.pos });
    }
  }
  const teams = [];
  for (const [, c] of centres) for (const t of c.teams || []) teams.push({ ...t, centre: c.name });
  teams.sort((a, b) => eventIndex(config, a.event) - eventIndex(config, b.event) || a.centre.localeCompare(b.centre) || a.pos.localeCompare(b.pos));
  // team chest numbers are drawn by lot, one per Sakha, and the same for all of that Sakha's team events
  const noTeamNo = new Set();
  teams.forEach(t => {
    const no = teamNos[teamKey(t.centre, t.sakha)]?.no;
    if (!no) { noTeamNo.add(`${t.sakha || "(no Sakha)"} (${t.centre})`); return; }
    const id = String(no), L = listFor(t.event, "op");
    L.entries.push({ eid: `${L.key}__t${id}`, id, name: `${t.sakha} Sakha team`, gender: "", sakha: t.sakha, centre: t.centre, pos: t.pos, notes: t.notes || "",
      members: t.members.map(m => { const p = participants.get(m.pid) || {}; return { name: p.name || "?", role: m.role, chest: chestOf.get(m.pid) || "" }; }) });
  });
  if (noTeamNo.size) warnings.unshift(`${noTeamNo.size} Sakha${noTeamNo.size === 1 ? " has" : "s have"} no team chest number yet, so their teams are not in the event lists: ${[...noTeamNo].join(", ")}. Draw lots under Team chest numbers, then build again.`);
  for (const L of lists.values()) L.entries.sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
  return { lists: [...lists.values()], chestUpdates, warnings, teamsLeftOut: noTeamNo.size };
}

// ================================================================ PARTICIPANTS & ADMIT CARDS
let peopleFilter = "", peopleCards = false, onlyNoGender = false;
export function vPeople(view, ctx) {
  const { S, gl, D } = ctx; ctx.watchPeople();
  const canSetGender = ctx.can.chief() && ctx.phase() === "setup";
  const draw = () => {
    const q = peopleFilter.toLowerCase();
    const needGender = p => !p.gender && (p.events || []).length;   // gender matters for Kalaprathibha / Kalathilakam (individual events)
    const list = [...S.participants.values()].filter(p => (!q || [p.name, p.centre, p.sakha, String(p.chest || "")].some(x => String(x || "").toLowerCase().includes(q))) && (!onlyNoGender || needGender(p)))
      .sort((a, b) => (Number(a.chest) || 99999) - (Number(b.chest) || 99999) || a.name.localeCompare(b.name));
    const body = $("#peopleBody"); if (!body) return;
    const missing = [...S.participants.values()].filter(needGender).length;
    $("#peopleCount").textContent = `${list.length} of ${S.participants.size}`;
    $("#genderBox").innerHTML = missing ? `<div class="banner warn" style="display:block"><b>${missing} participant(s) in individual events have no gender.</b> The Centre registration form has no gender column (only solo songs and Margamkali show it). Kalaprathibha (male) and Kalathilakam (female) need it: set it in the table${canSetGender ? "" : " (admins and the chief tabulator, while the year is being set up)"}.
        <button class="btn" id="onlyNoGender" style="margin-left:8px">${onlyNoGender ? "Show everyone" : "Show only these"}</button></div>`
      : onlyNoGender ? `<div class="banner ok">Everyone in individual events has a gender. <button class="btn" id="onlyNoGender">Show everyone</button></div>` : "";
    const og = $("#onlyNoGender"); if (og) og.onclick = () => { onlyNoGender = !onlyNoGender; if (onlyNoGender) peopleCards = false; draw(); };
    body.innerHTML = peopleCards
      ? `<div class="admit">${list.map(p => `<div class="card-admit">${p.photo ? `<img src="${esc(p.photo)}" alt="Photo, chest ${esc(p.chest || "")}">` : '<div class="nophoto">No photo</div>'}
          <div><div class="ch">${esc(p.chest || "—")}</div>
          <ul class="evs">${[...(p.events || []).map(e => `<li>${esc(e)}</li>`), ...(p.teams || []).map(t => `<li>${esc(t)} <span class="muted">(team)</span></li>`)].join("")}</ul></div></div>`).join("")}</div>`
      : `<div class="panel scroll"><table><thead><tr><th>Photo</th><th>Chest</th><th>Name</th><th>Group</th><th>Date of birth</th><th>Sakha</th><th>Centre</th><th>Events</th><th>Phone</th></tr></thead><tbody>
          ${list.map(p => `<tr><td>${p.photo ? `<img class="thumb" src="${esc(p.photo)}" alt="">` : '<span class="chip bad">none</span>'}</td><td class="num"><b>${esc(p.chest || "—")}</b></td><td>${esc(p.name)}<div class="small muted">${canSetGender ? `<select class="in" data-gender="${esc(p.pid)}" aria-label="Gender of ${esc(p.name)}" style="padding:1px 4px">${["", "Male", "Female"].map(g => `<option value="${g}" ${(p.gender || "") === g ? "selected" : ""}>${g || "Gender?"}</option>`).join("")}</select>` : esc(p.gender) || '<span class="chip bad">gender?</span>'}</div></td><td>${esc(gl(p.group))}</td><td class="num small">${esc(fmtDate(p.dob))}</td><td>${esc(p.sakha)}</td><td>${esc(p.centre)}</td><td class="small">${esc([...(p.events || []), ...(p.teams || []).map(t => t + " (team)")].join(", "))}</td><td class="num small">${esc(p.phone || "")}</td></tr>`).join("") || '<tr><td colspan="9" class="muted">No participants yet. Import Centre forms first.</td></tr>'}
        </tbody></table></div>`;
  };
  view.dataset.keep = "1";
  view.innerHTML = `<div class="view">
    <div class="vhead"><div><h2>Participants</h2><p>Everyone from the saved Centre forms, with photos and chest numbers. Switch to admit cards to print them (about 9 per A4 page). Admit cards show only the photo, chest number and events: no name, Sakha or Centre.</p></div>
      <div class="actions"><button class="btn" id="toggleCards">${peopleCards ? "Show table" : "Show admit cards"}</button><button class="btn" data-print>Print</button><button class="btn primary" id="dlCards">Download admit cards (PDF)</button><button class="btn" id="dlPeople">Download (.xlsx)</button><button class="btn" id="secListsBtn" aria-expanded="false" aria-controls="secLists">Lists for Centre secretaries</button></div></div>
    <section class="panel card" id="secLists" hidden></section>
    <div class="picker"><input class="txt" id="pq" placeholder="Search name, chest, Sakha or Centre" value="${esc(peopleFilter)}" style="flex:1 1 260px;max-width:420px"><span class="muted" id="peopleCount"></span></div>
    <div id="genderBox"></div>
    <div id="peopleBody"></div></div>`;
  $("#pq").oninput = e => { peopleFilter = e.target.value; draw(); };
  $("#toggleCards").onclick = () => { peopleCards = !peopleCards; $("#toggleCards").textContent = peopleCards ? "Show table" : "Show admit cards"; draw(); };
  view.querySelector("[data-print]").onclick = () => window.print();
  $("#dlCards").onclick = () => {
    const q = peopleFilter.toLowerCase();
    const list = [...S.participants.values()].filter(p => p.chest && (!q || [p.name, p.centre, p.sakha, String(p.chest)].some(x => String(x || "").toLowerCase().includes(q))))
      .sort((a, b) => Number(a.chest) - Number(b.chest));
    if (!list.length) return toast("No participants with chest numbers yet. Build the event lists first.", "bad");
    try {
      admitCardsPdf(list, { year: S.edition?.name || S.ed, date: ctx.cfg().eventDate, venue: ctx.cfg().venue, gl },
        `Kalamela_${S.ed}_Admit_Cards${q ? "_" + q.replace(/[^a-z0-9]+/g, "-") : ""}.pdf`);
      const skipped = [...S.participants.values()].filter(p => !p.chest).length;
      toast(`Admit cards for ${list.length} participant(s) downloaded.${skipped && !q ? ` ${skipped} without a chest number were left out.` : ""}`);
    } catch (e) { console.error(e); toast("Couldn't make the PDF. Reload the page and try again.", "bad"); }
  };
  $("#dlPeople").onclick = () => downloadXlsx(`Kalamela_${S.ed}_Participants.xlsx`, [{ name: "Participants", rows: [["Chest", "Name", "Gender", "Date of birth", "Group", "Sakha", "Centre", "Membership", "Phone", "Events", "Team events", "Photo"],
    ...[...S.participants.values()].sort((a, b) => (a.chest || 99999) - (b.chest || 99999)).map(p => [p.chest || "", p.name, p.gender, fmtDate(p.dob), gl(p.group), p.sakha, p.centre, p.membership, p.phone, (p.events || []).join(", "), (p.teams || []).join(", "), p.photo ? "Yes" : "No"])] }]);
  // Lists for Centre secretaries: each Centre's participants with chest numbers and events, and its teams with team numbers
  const secBox = $("#secLists");
  $("#secListsBtn").onclick = () => {
    secBox.hidden = !secBox.hidden; $("#secListsBtn").setAttribute("aria-expanded", String(!secBox.hidden));
    if (secBox.hidden) return;
    const cs = [...S.centres.entries()].sort(([, a], [, b]) => String(a.name).localeCompare(String(b.name)));
    secBox.innerHTML = `<h3>Lists for Centre secretaries</h3>
      <p class="small muted">For each Centre: its participants with chest number, group, Sakha and events, then its team entries with the Sakha's team chest number and members. Each Centre starts on a new page (PDF) or sheet (Excel). Build the event lists and draw the team chest numbers first, so every number is there.</p>
      <div class="picker"><select class="sel" id="secListCentre" aria-label="Centre"><option value="">All Centres (${cs.length})</option>${cs.map(([id, c]) => `<option value="${esc(id)}">${esc(c.name)}</option>`).join("")}</select>
      <button class="btn primary" id="secListPdf">Download PDF</button><button class="btn" id="secListXlsx">Download Excel</button></div>
      <div id="secListNote"></div>`;
    const pick = () => {
      const id = $("#secListCentre").value, cfgNow = ctx.cfg();
      const teamNoOf = (centre, sakha) => {
        const k = teamKey(centre, sakha), n = S.teamNos?.nos?.[k]?.no; if (n) return n;
        for (const L of S.lists.values()) if (L.grp === "op") { const e = (L.entries || []).find(x => teamKey(x.centre, x.sakha) === k); if (e) return e.id; }
        return "";
      };
      const order = ev => { const i = eventIndex(cfgNow, ev); return i < 0 ? 999 : i; };
      const data = cs.filter(([cid]) => !id || cid === id).map(([cid, c]) => centreListData(cid, c, S.participants, teamNoOf, gl, order));
      const noChest = data.reduce((n, d) => n + d.noChest, 0), noTeam = data.reduce((n, d) => n + d.noTeamNo, 0);
      $("#secListNote").innerHTML = noChest || noTeam ? `<div class="banner warn" style="display:block">${noChest ? `${noChest} participant(s) have no chest number yet: build the event lists first. ` : ""}${noTeam ? `${noTeam} team entr${noTeam === 1 ? "y has" : "ies have"} no team chest number: draw lots under Centre forms → Team chest numbers (a team with no Sakha can't get one).` : ""} The list was still made, with "—" for the missing numbers.</div>` : "";
      const name = id ? fileSafe(S.centres.get(id)?.name) : "All_Centres";
      return { data, file: `Kalamela_${S.ed}_Centre_list_${name}` };
    };
    $("#secListCentre").onchange = () => { $("#secListNote").innerHTML = ""; };
    $("#secListPdf").onclick = () => {
      const { data, file } = pick(); if (!data.length) return toast("No Centre forms saved yet.", "bad");
      const date = ctx.cfg().eventDate;
      try {
        centreListsPdf(data, { year: S.edition?.name || S.ed, when: date ? new Date(date + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "", venue: ctx.cfg().venue }, file + ".pdf");
        toast(`Centre list${data.length === 1 ? "" : "s"} downloaded (${data.length} Centre${data.length === 1 ? "" : "s"}).`);
      } catch (e) { console.error(e); toast("Couldn't make the PDF. Reload the page and try again.", "bad"); }
    };
    $("#secListXlsx").onclick = () => { const { data, file } = pick(); if (!data.length) return toast("No Centre forms saved yet.", "bad"); centreListsXlsx(data, file + ".xlsx"); };
  };
  // Set a participant's gender (and in the event lists, so results use it without rebuilding)
  view.onchange = async e => {
    const sel = e.target.closest("[data-gender]"); if (!sel || view.dataset.v !== "people") return;
    const p = S.participants.get(sel.dataset.gender); if (!p) return;
    const gender = sel.value; sel.disabled = true;
    try {
      await D.updateParticipant(S.ed, p.pid, { gender });
      const changed = [];
      for (const L of S.lists.values()) {
        if (!(L.entries || []).some(x => x.pid === p.pid)) continue;
        changed.push({ ...L, entries: L.entries.map(x => (x.pid === p.pid ? { ...x, gender } : x)) });
      }
      if (changed.length) await D.writeBuild(S.ed, [], changed, []);
      D.logAdmin(S.ed, "gender", `${p.name} (${p.centre}): ${gender || "cleared"}`);
      toast(`${p.name}: ${gender || "gender cleared"}`);
    } catch (err) { fail(err); sel.value = p.gender || ""; }
    sel.disabled = false;
  };
  view._refresh = draw; draw();
}

/** Printable admit cards: 8 per A4 page (2 × 4), cut along the borders. Photo, chest number, group, events and the
 *  Kalamela's name, date and venue. No name, Sakha or Centre, so judges and stage staff identify people by chest number. */
function admitCardsPdf(list, { year, date, venue, gl }, fileName) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const M = 10, GAP = 5, W = (210 - 2 * M - GAP) / 2, H = (297 - 2 * M - 3 * GAP) / 4;
  const maroon = [166, 9, 52], ink = [31, 26, 29], muted = [95, 88, 92], line = [207, 198, 203];
  const when = date ? new Date(date + "T00:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";
  doc.setProperties({ title: `${SITE_NAME} ${year} – admit cards`, author: ORG_NAME });
  list.forEach((p, i) => {
    if (i && i % 8 === 0) doc.addPage();
    const k = i % 8, x = M + (k % 2) * (W + GAP), y = M + Math.floor(k / 2) * (H + GAP);
    doc.setDrawColor(...line); doc.setLineWidth(0.3); doc.roundedRect(x, y, W, H, 2.5, 2.5);
    // header band with the logo
    doc.setFillColor(...maroon); doc.roundedRect(x, y, W, 12, 2.5, 2.5, "F"); doc.rect(x, y + 6, W, 6, "F");
    doc.setFillColor(255, 255, 255); doc.roundedRect(x + 2.6, y + 1.6, 8.8, 8.8, 1.2, 1.2, "F");   // Kalamela logo on a white tile
    try { doc.addImage(LOGO_JPEG, "JPEG", x + 3.1, y + 2.1, 7.8, 7.8); } catch {}
    doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(10.5);
    doc.text(`${SITE_NAME.toUpperCase()} ${year}`, x + 12.5, y + 5.6);
    doc.setFont("helvetica", "normal"); doc.setFontSize(6.6); doc.text(ORG_NAME, x + 12.5, y + 9.4);
    doc.setFontSize(6.3); doc.text("ADMIT CARD", x + W - 4, y + 5.6, { align: "right" });
    // photo
    const px = x + 4, py = y + 15.5, pw = 27, ph = 33.75;
    let drawn = false;
    if (p.photo) { try { doc.addImage(p.photo, "JPEG", px, py, pw, ph); drawn = true; } catch { drawn = false; } }
    if (!drawn) { doc.setFillColor(239, 235, 237); doc.rect(px, py, pw, ph, "F"); doc.setTextColor(...muted); doc.setFontSize(7); doc.text("Paste photo", px + pw / 2, py + ph / 2, { align: "center" }); }
    doc.setDrawColor(...line); doc.rect(px, py, pw, ph);
    // chest number and group
    const tx = x + 35;
    doc.setTextColor(...muted); doc.setFont("helvetica", "bold"); doc.setFontSize(6.5); doc.text("CHEST NO.", tx, y + 18);
    doc.setTextColor(...ink); doc.setFontSize(30); doc.text(String(p.chest), tx - 0.6, y + 29);
    doc.setFillColor(239, 235, 237); const g = gl(p.group) || ""; doc.setFontSize(7.5); const gw = doc.getTextWidth(g) + 5;
    doc.roundedRect(tx, y + 31.5, gw, 5, 2.5, 2.5, "F"); doc.setTextColor(...ink); doc.text(g, tx + 2.5, y + 35);
    // QR code: opens the participant's "My Kalamela" page (events, stages, times, live progress)
    if (window.qrcode) {
      try {
        const qr = window.qrcode(0, "M"); qr.addData(new URL("me.html#" + p.chest, location.href).href); qr.make();
        const n = qr.getModuleCount(), size = 17, cell = size / n, qx = x + W - 4 - size, qy = y + 14.5;
        doc.setFillColor(...ink);
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) doc.rect(qx + c * cell, qy + r * cell, cell + 0.02, cell + 0.02, "F");
        doc.setTextColor(...muted); doc.setFont("helvetica", "normal"); doc.setFontSize(5.4);
        doc.text("Scan: my events", qx + size / 2, qy + size + 2.4, { align: "center" }); doc.setFont("helvetica", "bold");
      } catch {}
    }
    // events
    doc.setTextColor(...muted); doc.setFontSize(6.5); doc.text("EVENTS", tx, y + 41.5);
    doc.setTextColor(...ink); doc.setFont("helvetica", "normal"); doc.setFontSize(7.6);
    const evs = [...(p.events || []), ...(p.teams || []).map(t => t + " – team")];
    let ly = y + 45.2; const maxY = y + H - 9.5;
    for (const ev of evs) {
      const lines = doc.splitTextToSize("• " + ev, W - 35 - 4);
      if (ly + (lines.length - 1) * 3.3 > maxY) { doc.text("…", tx, ly); break; }
      doc.text(lines, tx, ly); ly += lines.length * 3.3;
    }
    // footer: date and venue
    doc.setDrawColor(...line); doc.line(x + 4, y + H - 7, x + W - 4, y + H - 7);
    doc.setTextColor(...muted); doc.setFontSize(6.8);
    doc.text([when, venue].filter(Boolean).join("  ·  "), x + 4, y + H - 3);
  });
  doc.save(fileName);
}

// ================================================================ RULES
let work = null, workEd = null;
export function vRules(view, ctx) {
  const { S, cfg, phase, D } = ctx;
  if (!work || workEd !== S.ed) { work = clone(cfg()); workEd = S.ed; }
  const isOwner = S.user && S.user.email === D.ownerEmail();
  const locked = phase() === "archived" || (phase() === "live" && !isOwner);
  view.dataset.keep = "1";
  const num = (path, v) => `<input class="txt" type="number" step="any" data-path="${path}" value="${esc(v ?? "")}" ${locked ? "disabled" : ""}>`;
  const txt = (path, v, ph = "") => `<input class="txt" data-path="${path}" value="${esc(v ?? "")}" placeholder="${esc(ph)}" ${locked ? "disabled" : ""}>`;
  const draw = () => {
    view.innerHTML = `<div class="view">
      <div class="vhead"><div><h2>Rules for ${esc(S.edition?.name || S.ed)}</h2><p>Events, judging criteria, age groups and points for this year. Change them when the Kalamela Manual changes. Changes apply to this year only.</p></div>
        <div class="actions"><button class="btn" id="resetRules" ${locked ? "disabled" : ""}>Undo unsaved changes</button><button class="btn primary" id="saveRules" ${locked ? "disabled" : ""}>Save rules</button></div></div>
      ${phase() === "live" && !isOwner ? `<div class="banner info">The year is Live, so the scoring rules are locked. Only the Diocese account can change them now.</div>` : ""}
      ${S.lists.size ? `<div class="banner warn">Event lists are already built. Renaming or removing an event now will break its list – rebuild the lists afterwards. Changing criteria or maximum marks affects scores already entered.</div>` : ""}
      <div id="rulesMsg"></div>
      <section class="card"><h3>Day and general rules</h3><div class="grid2">
        <label class="field"><span>Kalamela date</span><input class="txt" type="date" data-path="eventDate" value="${esc(work.eventDate || "")}" ${locked ? "disabled" : ""}></label>
        <label class="field"><span>Venue</span>${txt("venue", work.venue)}</label>
        <label class="field"><span>Max individual events per person</span>${num("maxIndividualEvents", work.maxIndividualEvents)}</label>
        <label class="field"><span>Minimum % for a place</span>${num("minPercent", work.minPercent)}</label>
        <label class="field"><span>Kalaprathibha / Kalathilakam minimum points</span>${num("awardMinPoints", work.awardMinPoints)}</label>
        <label class="field"><span>Points, individual (1st, 2nd, 3rd)</span>${txt("points.individual", (work.points?.individual || []).join(", "), "5, 3, 1")}</label>
        <label class="field"><span>Points, team (1st, 2nd, 3rd)</span>${txt("points.team", (work.points?.team || []).join(", "), "15, 10, 5")}</label>
        <label class="field"><span>Fee per individual entry (Rs.)</span>${num("fees.individual", work.fees?.individual)}</label>
        <label class="field"><span>Fee per team (Rs.)</span>${num("fees.team", work.fees?.team)}</label>
        <label class="field"><span>Shakha Vihitham per Sakha (Rs.)</span>${num("fees.sakha", work.fees?.sakha)}</label></div></section>
      <section class="card"><h3>Age groups</h3><p>Born on or after "From" and on or before "To" (leave To empty for "or later"). The labels must match the sheet names in the Centre form.</p>
        ${(work.groups || []).map((g, i) => `<div class="grid2"><label class="field"><span>Label</span>${txt(`groups.${i}.label`, g.label)}</label>
          <label class="field"><span>Born from</span><input class="txt" type="date" data-path="groups.${i}.from" value="${esc(g.from || "")}" ${locked ? "disabled" : ""}></label>
          <label class="field"><span>Born to</span><input class="txt" type="date" data-path="groups.${i}.to" value="${esc(g.to || "")}" ${locked ? "disabled" : ""}></label></div>`).join("")}</section>
      <section class="card"><h3>Events and judging criteria</h3><p>Criteria are typed by the tabulation room in the order shown (A, B, C…), the same order as the printed judging sheets. Event names must match the Centre form exactly.</p>
        <div id="evList" style="display:grid;gap:10px">${(work.events || []).map((e, i) => evCard(e, i)).join("")}</div>
        <div><button class="btn" id="addEv" ${locked ? "disabled" : ""}>Add event</button></div></section></div>`;
    wire();
  };
  const evCard = (e, i) => {
    const total = (e.criteria || []).reduce((a, c) => a + Number(c.max || 0), 0);
    return `<div class="evcard" data-ev="${i}">
      <div class="head"><label class="field"><span>Event ${i + 1}</span>${txt(`events.${i}.name`, e.name)}</label>
        <label class="field"><span>Type</span><select class="txt" data-path="events.${i}.type" ${locked ? "disabled" : ""}><option value="individual" ${e.type === "individual" ? "selected" : ""}>Individual</option><option value="team" ${e.type === "team" ? "selected" : ""}>Team</option></select></label>
        <label class="field"><span>For</span><select class="txt" data-path="events.${i}.gender" ${locked ? "disabled" : ""}>${["Any", "Male", "Female"].map(g => `<option ${e.gender === g ? "selected" : ""}>${g}</option>`).join("")}</select></label>
        <label class="field"><span>Judges</span><select class="txt" data-path="events.${i}.judges" data-num="1" ${locked ? "disabled" : ""}><option value="2" ${Number(e.judges) !== 1 ? "selected" : ""}>2</option><option value="1" ${Number(e.judges) === 1 ? "selected" : ""}>1</option></select></label>
        <div style="display:flex;gap:4px"><button class="btn" data-mv="${i}" data-d="-1" title="Move up" ${locked ? "disabled" : ""}>↑</button><button class="btn" data-mv="${i}" data-d="1" title="Move down" ${locked ? "disabled" : ""}>↓</button><button class="btn danger" data-del="${i}" title="Remove event" ${locked ? "disabled" : ""}>✕</button></div></div>
      ${e.type === "team" ? `<div class="grid2"><label class="field"><span>Min members</span>${num(`events.${i}.teamMin`, e.teamMin)}</label><label class="field"><span>Max members</span>${num(`events.${i}.teamMax`, e.teamMax)}</label>
        <label class="field"><span>Substitutes allowed</span>${num(`events.${i}.substitutes`, e.substitutes ?? 2)}</label>
        <label class="field"><span>Song needed for vetting</span><select class="txt" data-path="events.${i}.needsSong" data-bool="1" ${locked ? "disabled" : ""}><option value="false">No</option><option value="true" ${e.needsSong ? "selected" : ""}>Yes</option></select></label></div>` : ""}
      <div class="crit">${(e.criteria || []).map((c, j) => `<div class="cr"><b>${LETTERS[j]}</b><input class="txt" data-path="events.${i}.criteria.${j}.name" value="${esc(c.name)}" aria-label="Criterion ${LETTERS[j]} name" ${locked ? "disabled" : ""}>
        <input class="txt" type="number" data-path="events.${i}.criteria.${j}.max" value="${esc(c.max)}" aria-label="Criterion ${LETTERS[j]} maximum" ${locked ? "disabled" : ""}><button class="btn" data-rmc="${i}.${j}" title="Remove criterion" ${locked ? "disabled" : ""}>✕</button></div>`).join("")}
        <div style="display:flex;gap:10px;align-items:center"><button class="btn" data-addc="${i}" ${locked || (e.criteria || []).length >= 10 ? "disabled" : ""}>Add criterion</button>
          <span class="small ${total === 100 ? "muted" : ""}" style="${total === 100 ? "" : "color:var(--bad);font-weight:600"}">Total per judge: ${total}${total === 100 ? "" : " (usually 100)"}</span></div></div></div>`;
  };
  const setPath = (path, v) => { const ks = path.split("."); let o = work; for (const k of ks.slice(0, -1)) o = o[/^\d+$/.test(k) ? Number(k) : k] ??= {}; o[ks.at(-1)] = v; };
  function wire() {
    $$("[data-path]", view).forEach(inp => inp.onchange = () => {
      const p = inp.dataset.path; let v = inp.value;
      if (p.startsWith("points.")) v = v.split(/[,\s]+/).filter(Boolean).map(Number);
      else if (inp.type === "number" || inp.dataset.num) v = v === "" ? null : Number(v);
      else if (inp.dataset.bool) v = v === "true";
      else v = v.trim();
      setPath(p, v);
      if (/\.(type|criteria\.\d+\.max)$/.test(p)) draw();
    });
    const ev = () => work.events;
    $$("[data-mv]", view).forEach(b => b.onclick = () => { const i = +b.dataset.mv, j = i + +b.dataset.d; if (j < 0 || j >= ev().length) return; [ev()[i], ev()[j]] = [ev()[j], ev()[i]]; draw(); });
    $$("[data-del]", view).forEach(b => b.onclick = () => { ev().splice(+b.dataset.del, 1); draw(); });
    $$("[data-addc]", view).forEach(b => b.onclick = () => { (ev()[+b.dataset.addc].criteria ||= []).push({ name: "", max: 20 }); draw(); });
    $$("[data-rmc]", view).forEach(b => b.onclick = () => { const [i, j] = b.dataset.rmc.split(".").map(Number); ev()[i].criteria.splice(j, 1); draw(); });
    $("#addEv").onclick = () => { ev().push({ name: "New event", type: "individual", gender: "Any", judges: 2, criteria: [{ name: "", max: 20 }] }); draw(); };
    $("#resetRules").onclick = () => { work = clone(cfg()); draw(); };
    $("#saveRules").onclick = async () => {
      const errs = validateConfig(work);
      if (errs.length) { $("#rulesMsg").innerHTML = `<div class="banner bad" style="display:block">Fix these first:<ul>${errs.map(e => `<li>${esc(e)}</li>`).join("")}</ul></div>`; return; }
      try { await D.updateEdition(S.ed, { config: work }); D.logAdmin(S.ed, "rules", "Rules saved"); $("#rulesMsg").innerHTML = `<div class="banner ok">Rules saved.</div>`; toast("Rules saved"); }
      catch (e) { fail(e); }
    };
  }
  draw();
}
export function validateConfig(c) {
  const errs = [], names = new Set();
  if (!(c.groups || []).length) errs.push("Add at least one age group.");
  for (const g of c.groups || []) if (!g.label || !g.from) errs.push(`Age group "${g.label || "?"}" needs a label and a "born from" date.`);
  for (const [i, e] of (c.events || []).entries()) {
    if (!e.name) errs.push(`Event ${i + 1} has no name.`);
    else if (names.has(e.name)) errs.push(`"${e.name}" appears twice.`); else names.add(e.name);
    if (!(e.criteria || []).length) errs.push(`${e.name || "Event " + (i + 1)}: add at least one criterion.`);
    for (const cr of e.criteria || []) if (!cr.name || !(Number(cr.max) > 0)) errs.push(`${e.name}: every criterion needs a name and a maximum above 0.`);
    if (e.type === "team" && !(Number(e.teamMax) >= Number(e.teamMin) && Number(e.teamMin) >= 1)) errs.push(`${e.name}: team min and max members are not valid.`);
  }
  for (const k of ["individual", "team"]) if ((c.points?.[k] || []).length !== 3 || c.points[k].some(n => !isFinite(n))) errs.push(`Points (${k}) must be three numbers, e.g. 5, 3, 1.`);
  return [...new Set(errs)];
}

// ================================================================ YEARS
export function vYears(view, ctx) {
  const { S, D } = ctx;
  view.dataset.keep = "1";
  const owner = S.user && S.user.email === D.ownerEmail();
  const draw = () => {
    const eds = [...S.editions].sort((a, b) => b.id.localeCompare(a.id));
    const next = (() => { const y = new Date().getFullYear(), m = new Date().getMonth(); const start = m >= 6 ? y : y - 1; return `${start}-${String((start + 1) % 100).padStart(2, "0")}`; })();
    view.innerHTML = `<div class="view">
      <div class="vhead"><div><h2>Kalamela years</h2><p>Each year has its own entries, marks and results. Past years stay here, read-only, once archived.</p></div></div>
      <div id="yearsMsg"></div>
      ${eds.length ? `<div class="panel scroll"><table><thead><tr><th>Year</th><th>Phase</th><th>Event lists</th><th>Created</th><th>Change phase</th></tr></thead><tbody>
        ${eds.map(e => `<tr><td><b>${esc(e.name || e.id)}</b> ${e.id === S.ed ? '<span class="chip ok">open</span>' : `<button class="btn" data-open="${esc(e.id)}" style="padding:2px 8px">Open</button>`}</td>
          <td><span class="phase ${esc(e.phase)}">${esc(phaseName(e.phase))}</span></td><td class="small">${e.listsBuiltAt ? esc(fmtTime(e.listsBuiltAt)) : "—"}</td><td class="small">${esc(fmtTime(e.createdAt))}</td>
          <td style="display:flex;gap:6px;flex-wrap:wrap">${e.phase === "setup" ? `<button class="btn primary" data-ph="${esc(e.id)}" data-to="live">Go live</button>` : ""}
            ${e.phase === "live" ? `${owner ? `<button class="btn" data-ph="${esc(e.id)}" data-to="setup">Back to setting up</button>` : ""}<button class="btn" data-ph="${esc(e.id)}" data-to="archived">Archive</button>` : ""}
            ${e.phase === "archived" ? (owner ? `<button class="btn" data-ph="${esc(e.id)}" data-to="setup">Reopen</button>` : `<span class="small muted">Read only</span>`) : ""}</td></tr>`).join("")}</tbody></table></div>` : `<div class="banner info">No Kalamela year yet. Create the first one below.</div>`}
      <section class="card"><h3>Start a new year</h3><p>Rules are copied from the year you choose, so you only change what's new. Entries and marks always start empty.</p>
        <div class="grid2"><label class="field"><span>Year (used in file names)</span><input class="txt" id="nyId" value="${esc(next)}" placeholder="2027-28"></label>
          <label class="field"><span>Display name</span><input class="txt" id="nyName" value="${esc(next.replace("-", "–"))}" placeholder="2027–28"></label>
          <label class="field"><span>Copy rules from</span><select class="txt" id="nyFrom">${eds.map(e => `<option value="${esc(e.id)}">${esc(e.name || e.id)}</option>`).join("")}<option value="">Built-in defaults (2026–27 Manual)</option></select></label></div>
        <div><button class="btn primary" id="nyCreate">Create year</button></div></section>
      <section class="card"><h3>What the phases mean</h3><p><b>Setting up</b>: import Centre forms, build event lists, practise marks entry, clear practice marks. <b>Live</b>: the day itself – entries are locked and marks can't be bulk-deleted; only the Diocese account can switch it back. <b>Archived</b>: read-only for everyone; only the Diocese account can reopen it.</p></section></div>`;
    $$("[data-open]", view).forEach(b => b.onclick = () => { $("#edPick") && ($("#edPick").value = b.dataset.open, $("#edPick").dispatchEvent(new Event("change"))); });
    $$("[data-ph]", view).forEach(b => b.onclick = async () => {
      const to = b.dataset.to, id = b.dataset.ph;
      const msgs = { live: ["Go live?", "Centre forms and event lists will be locked, and practice marks can no longer be cleared. Do this on the morning of the Kalamela after clearing practice marks.", "Go live", ""],
                     setup: ["Go back to setting up?", "Entries become editable again and marks could be cleared. Only do this if something must be corrected.", "Back to setting up", ""],
                     archived: ["Archive this year?", "Everything becomes read-only for everyone. Only the Diocese account can reopen it.", "Archive", "ARCHIVE"] }[to];
      if (!(await confirmBox($("#yearsMsg"), { title: msgs[0], body: msgs[1], confirmLabel: msgs[2], typeWord: msgs[3], danger: to !== "live" }))) return;
      try { await D.updateEdition(id, { phase: to }); D.logAdmin(id, "phase", `Phase set to ${to}`); toast(`Phase: ${phaseName(to)}`); } catch (e) { fail(e); }
    });
    $("#nyCreate").onclick = async () => {
      const id = $("#nyId").value.trim(), name = $("#nyName").value.trim() || id, from = $("#nyFrom").value;
      if (!/^[0-9]{4}-[0-9]{2}$/.test(id)) return toast("Use the form 2027-28 for the year.", "bad");
      if (S.editions.some(e => e.id === id)) return toast("That year already exists.", "bad");
      const src = from ? S.editions.find(e => e.id === from)?.config : DEFAULT_CONFIG;
      try { await D.createEdition(id, { name, config: clone(src || DEFAULT_CONFIG) }); toast(`${name} created`); } catch (e) { fail(e); }
    };
  };
  view._refresh = draw; draw();
}

// ================================================================ TEAM & ROLES
let usersCache = [], usersUnsub = null;
export function vTeam(view, ctx) {
  const { S, D } = ctx;
  view.dataset.keep = "1";
  const ROLES = { admin: "Admin", chief: "Chief tabulator", tabulator: "Tabulator", stage: "Stage manager", viewer: "Viewer", secretary: "Centre secretary" };
  const draw = () => {
    const el = $("#teamBody"); if (!el) return;
    const owner = D.ownerEmail();
    const stages = (S.plan && S.plan.stages) || [];
    // a stage manager can be limited to some stages; none ticked = every stage
    const centres = [...S.centres.entries()].sort((a, b) => (a[1].name || "").localeCompare(b[1].name || ""));
    // a Centre secretary sees and proposes changes for one Centre only
    const centreCell = u => !centres.length ? '<span class="muted small">Upload the Centre forms first</span>'
      : `<select class="in" data-ucentre="${esc(u.email)}" aria-label="Centre of ${esc(u.email)}"><option value="">Choose the Centre…</option>${centres.map(([id, c]) => `<option value="${esc(id)}" ${u.centre === id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}${u.centre && !S.centres.has(u.centre) ? `<option value="${esc(u.centre)}" selected>${esc(u.centre)} (not in this year)</option>` : ""}</select>
         ${u.centre ? "" : '<div class="small warn-text">No Centre chosen: they see nothing yet</div>'}`;
    const stageCell = u => u.role === "secretary" ? centreCell(u) : u.role !== "stage" ? '<span class="muted small">—</span>'
      : !stages.length ? '<span class="muted small">Set up stages under Schedule first</span>'
      : `<div class="tm-stages" role="group" aria-label="Stages ${esc(u.email)} manages">${stages.map(st => `<label class="tm-st"><input type="checkbox" data-ust="${esc(u.email)}" value="${esc(st.id)}" ${(u.stages || []).includes(st.id) ? "checked" : ""}> ${esc(st.name)}</label>`).join("")}</div>
         <div class="small ${(u.stages || []).filter(id => stages.some(st => st.id === id)).length ? "muted" : "warn-text"}">${(u.stages || []).filter(id => stages.some(st => st.id === id)).length ? `Sees and runs only the ticked stage${(u.stages || []).length === 1 ? "" : "s"}` : "None ticked: sees and runs every stage"}</div>`;
    el.innerHTML = `<div class="panel scroll"><table><thead><tr><th>Email</th><th>Name / note</th><th>Role</th><th>Stages / Centre</th><th></th></tr></thead><tbody>
      <tr><td><b>${esc(owner)}</b></td><td class="muted">Diocese account (always admin)</td><td>Admin</td><td><span class="muted small">All</span></td><td></td></tr>
      ${usersCache.filter(u => u.email !== owner).sort((a, b) => a.email.localeCompare(b.email)).map(u => `<tr><td>${esc(u.email)}</td><td>${esc(u.name || "")}</td>
        <td><select class="in" data-role="${esc(u.email)}" aria-label="Role for ${esc(u.email)}">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${u.role === k ? "selected" : ""}>${v}</option>`).join("")}</select></td>
        <td>${stageCell(u)}</td>
        <td><button class="btn danger" data-rmu="${esc(u.email)}" style="padding:2px 8px" ${u.email === S.user.email ? "disabled title='You cannot remove yourself'" : ""}>Remove</button></td></tr>`).join("")}</tbody></table></div>`;
    $$("[data-role]", el).forEach(s => s.onchange = () => { const u = usersCache.find(x => x.email === s.dataset.role); D.setUser(u.email, { role: s.value, name: u.name || "", stages: u.stages || [], ...(u.centre ? { centre: u.centre } : {}) }).then(() => toast("Role updated")).catch(fail); });
    $$("[data-ucentre]", el).forEach(s => s.onchange = () => {
      const u = usersCache.find(x => x.email === s.dataset.ucentre); if (!u) return;
      u.centre = s.value; draw();
      D.setUser(u.email, { role: u.role, name: u.name || "", stages: u.stages || [], ...(s.value ? { centre: s.value } : {}) })
        .then(() => toast(s.value ? `${u.email}: ${S.centres.get(s.value)?.name || s.value}` : `${u.email}: no Centre`)).catch(fail);
    });
    $$("[data-ust]", el).forEach(c => c.onchange = () => {
      const u = usersCache.find(x => x.email === c.dataset.ust); if (!u) return;
      const ids = $$(`[data-ust="${CSS.escape(u.email)}"]:checked`, el).map(x => x.value);
      u.stages = ids; draw();
      D.setUser(u.email, { role: u.role, name: u.name || "", stages: ids, ...(u.centre ? { centre: u.centre } : {}) })
        .then(() => toast(ids.length ? `${u.email}: ${ids.map(id => stages.find(st => st.id === id)?.name || id).join(", ")}` : `${u.email}: every stage`)).catch(fail);
    });
    $$("[data-rmu]", el).forEach(b => b.onclick = async () => { if (await confirmBox($("#teamBody"), { title: `Remove ${b.dataset.rmu}?`, body: "They lose access immediately.", confirmLabel: "Remove", danger: true })) D.removeUser(b.dataset.rmu).then(() => toast("Removed")).catch(fail); });
  };
  view.innerHTML = `<div class="view">
    <div class="vhead"><div><h2>Team &amp; roles</h2><p>Only people listed here can sign in. They sign in with the Google account of the email you add.</p></div></div>
    <section class="card"><h3>Add a person</h3><div class="grid2">
      <label class="field"><span>Google email</span><input class="txt" id="nuEmail" type="email" placeholder="name@gmail.com"></label>
      <label class="field"><span>Name or note</span><input class="txt" id="nuName" placeholder="e.g. Tabulation – Stage 2"></label>
      <label class="field"><span>Role</span><select class="txt" id="nuRole">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === "tabulator" ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
      <div><button class="btn primary" id="nuAdd">Add</button></div></section>
    <div id="teamBody"></div>
    <section class="card"><h3>Roles</h3><p><b>Admin</b>: everything, including Centre forms, rules, years and this list. <b>Chief tabulator</b>: tabulation plus committee tie decisions, participants and backups. <b>Tabulator</b>: intake ticks, marks entry and verification. <b>Stage manager</b>: their stage's running order (start / completed) and Present / Absent for each entry; no marks. Tick the stages each stage manager runs in the <b>Stages</b> column: they see and change only those (none ticked = every stage). <b>Viewer</b>: results and scoreboard only. <b>Centre secretary</b>: only their own Centre (choose it in the <b>Stages / Centre</b> column): they check its entries and send corrections, which wait under Centre forms for an admin to approve; nothing can be sent once the year is Live. After the Kalamela they see their Centre's results when you publish them (Results &amp; ties → Publish to Centre secretaries). They never see marks or other Centres.</p></section></div>`;
  $("#nuAdd").onclick = async () => {
    const email = $("#nuEmail").value.trim().toLowerCase(), name = $("#nuName").value.trim(), role = $("#nuRole").value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("Enter a valid email address.", "bad");
    try { await D.setUser(email, { role, name }); $("#nuEmail").value = ""; $("#nuName").value = ""; toast(`${email} added`); } catch (e) { fail(e); }
  };
  if (!usersUnsub) usersUnsub = D.watchUsers(list => { usersCache = list; if ($("#teamBody")) draw(); }, fail);
  view._refresh = draw; draw();
}

// ================================================================ BACKUP & AUDIT
export function vBackup(view, ctx) {
  const { S, D, gl, phase, can } = ctx;
  view.dataset.keep = "1";
  view.innerHTML = `<div class="view">
    <div class="vhead"><div><h2>Backup &amp; audit</h2><p>Take a backup every hour on the day. The audit log shows every saved mark and decision: who, when and what.</p></div></div>
    <div class="setup">
      <section class="card"><h3>Excel backup</h3><p>Every mark, the Control status, results, the scoreboard and the participant list, in one Excel file. Works as a manual fallback if the internet fails.</p><button class="btn primary" id="bkX">Download Excel backup</button></section>
      <section class="card"><h3>Full data backup</h3><p>Everything for this year (including photos) as a JSON file, for safekeeping in the Diocese Google Drive.</p><button class="btn" id="bkJ">Download full backup</button></section>
      ${can.admin() ? `<section class="card"><h3>Clear practice marks</h3><p>Deletes all marks, intake ticks and decisions for this year. Entries stay, and the audit log keeps a record that this was done. Only possible while the year is <b>Setting up</b>.</p>
        <button class="btn danger" id="clr" ${phase() === "setup" ? "" : "disabled"}>Clear practice marks</button><div id="clrMsg"></div></section>` : ""}
    </div>
    <section class="card"><h3>Audit log</h3><div><button class="btn" id="loadAudit">Show the latest 300 changes</button></div><div id="audit"></div></section></div>`;
  $("#bkX").onclick = () => {
    ctx.recompute(); const R = S.R, maxC = Math.max(1, ...ctx.cfg().events.map(e => (e.criteria || []).length));
    const head = ["Event", "Group", "Chest / Team", "Name", "Sakha", "Centre", "Attendance"];
    for (const j of [1, 2]) { for (let i = 0; i < maxC; i++) head.push(`J${j} ${LETTERS[i]}`); head.push(`J${j} written`); }
    head.push("J1 total", "J2 total", "Final", "%", "Check", "Verified", "Rank", "Position", "Points", "Committee note", "Entered by", "Entered at", "Verified by", "Verified at");
    const marks = [head];
    for (const e of R.events) for (const r of e.rows) {
      const m = r.m || {}, row = [e.ev, gl(e.grp), r.e.id, r.e.name, r.e.sakha, r.e.centre, r.att];
      for (const j of [1, 2]) { const a = m["j" + j] || []; for (let i = 0; i < maxC; i++) row.push(a[i] ?? ""); row.push(m["j" + j + "w"] ?? ""); }
      const t = ts => { if (!ts) return ""; const d = ts.toDate ? ts.toDate() : new Date(ts); return isNaN(d) ? "" : d.toLocaleString(); };
      row.push(r.t1 ?? "", r.t2 ?? "", r.final ?? "", r.pct ?? "", r.check, r.ver ? "Yes" : "", r.rank ?? "", r.pos, r.pts, r.note,
        m.enteredBy || m.by || "", t(m.enteredAt), r.ver ? m.verBy || "" : "", r.ver ? t(m.verAt) : ""); marks.push(row);
    }
    const control = [["Event", "Group", "Sheets received", "Time", "Venue", "Operator", "Entries", "Absent", "Entered OK", "Verified", "Status", "Announced (locked) by"], ...R.events.map(e => [e.ev, gl(e.grp), e.intake.rec ? "Yes" : "", e.intake.time || "", e.intake.venue || "", e.intake.op || "", e.n, e.absent, e.okc, e.verc, e.status, e.lock ? e.lock.by : ""])];
    const results = [["Event", "Group", "Status", "Place", "Chest / Team", "Name", "Sakha", "Centre", "Final"]];
    for (const e of R.events) for (const p of ["1st", "2nd", "3rd"]) for (const r of e.places[p]) results.push([e.ev, gl(e.grp), e.status, p, r.e.id, r.e.name, r.e.sakha, r.e.centre, r.final]);
    const board = [["Rank", "Centre", "Individual", "Team", "Total"], ...R.board.map(c => [c.rank, c.centre, c.ind, c.team, c.total])];
    const people = [["Chest", "Name", "Gender", "Date of birth", "Group", "Sakha", "Centre", "Phone"], ...[...S.participants.values()].map(p => [p.chest || "", p.name, p.gender, fmtDate(p.dob), gl(p.group), p.sakha, p.centre, p.phone || ""])];
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    downloadXlsx(`Kalamela_${S.ed}_Backup_${stamp}.xlsx`, [{ name: "Marks", rows: marks }, { name: "Control", rows: control }, { name: "Results", rows: results }, { name: "Scoreboard", rows: board }, ...(S.participants.size ? [{ name: "Participants", rows: people }] : [])]);
  };
  $("#bkJ").onclick = async () => {
    try { const data = await D.readAll(S.ed); const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
      downloadText(`Kalamela_${S.ed}_Full_${stamp}.json`, JSON.stringify({ edition: S.edition, exportedAt: new Date().toISOString(), ...data }, null, 1)); }
    catch (e) { fail(e); }
  };
  const clr = $("#clr");
  if (clr) clr.onclick = async () => {
    if (!(await confirmBox($("#clrMsg"), { title: "Clear all practice marks?", body: `This deletes ${S.marks.size} mark rows, all intake ticks and decisions for ${esc(S.edition?.name || S.ed)}. The audit log is kept.`, confirmLabel: "Clear", typeWord: "CLEAR", danger: true }))) return;
    try { const n = await D.clearPractice(S.ed); toast(`Cleared ${n} records`); } catch (e) { fail(e); }
  };
  $("#loadAudit").onclick = async () => {
    try {
      const rows = await D.readAudit(S.ed, 300), lookup = new Map();
      for (const L of S.lists.values()) for (const e of L.entries || []) lookup.set(e.eid, `${L.ev} · ${gl(L.grp)} · ${e.id}`);
      for (const L of S.lists.values()) lookup.set(L.key, `${L.ev} · ${gl(L.grp)}`);
      const what = a => a.kind === "verify" ? "Verified" : a.kind === "unverify" ? "Verification removed" : a.kind === "marks" && a.att && a.att !== "Present" ? a.att : a.kind === "marks" ? `J1 ${(a.j1 || []).map(v => v ?? "–").join("/")}${a.j2 && a.j2.length ? " · J2 " + a.j2.map(v => v ?? "–").join("/") : ""}${a.ver ? " · verified" : ""}`
        : a.kind === "decision" ? `Decision: ${a.pos}${a.note ? " – " + a.note : ""}`
        : a.kind === "lock" ? "Results announced – locked" : a.kind === "unlock" ? `Unlocked for a correction: ${a.detail || ""}` : a.detail || "";
      $("#audit").innerHTML = `<div class="scroll"><table><thead><tr><th>When</th><th>Who</th><th>Entry</th><th>What</th></tr></thead><tbody>
        ${rows.map(a => `<tr><td class="small num">${esc(fmtTime(a.at))}</td><td class="small">${esc(a.by)}</td><td class="small">${esc(a.eid ? lookup.get(a.eid) || a.eid : a.kind)}</td><td class="small mono">${esc(what(a))}</td></tr>`).join("") || '<tr><td colspan="4" class="muted">Nothing recorded yet.</td></tr>'}</tbody></table></div>`;
    } catch (e) { fail(e); }
  };
}
