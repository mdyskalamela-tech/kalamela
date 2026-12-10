// Schedule (admin) and Stage (stage managers) screens, and the data published for the participant page.
// Stages and rooms, the running order and planned times live in editions/{year}/plan/main.
// Live stage progress lives in public/{year}/status/{eventKey}; stage attendance in editions/{year}/att/{eid}.

import { $, $$, esc, toast, enqueue, confirmBox } from "./util.js";
import { autoPlan, normalise, MAX_PANELS, MAX_JUDGES, toMin, toHHMM } from "./autoplan.js";
import * as T from "./timers.js";

const store = { get: k => { try { return localStorage.getItem("mk." + k); } catch { return null; } },
                set: (k, v) => { try { localStorage.setItem("mk." + k, v); } catch {} } };
const STATUS = { pending: "Pending", active: "On stage now", done: "Completed" };
const statusPill = st => `<span class="pill ${st === "active" ? "s-ready" : st === "done" ? "s-locked" : "s-awaiting"}">${STATUS[st] || "Pending"}</span>`;
export const stageStatusOf = (S, key) => (S.status.get(key) || {}).status || "pending";

/** Event lists placed on a stage, in running order. */
export function stageQueue(S, stageId) {
  const items = (S.plan && S.plan.items) || {};
  return [...S.lists.values()].filter(L => items[L.key] && items[L.key].stage === stageId)
    .sort((a, b) => (items[a.key].order || 0) - (items[b.key].order || 0) || (items[a.key].start || "").localeCompare(items[b.key].start || ""));
}
export function stageName(S, id) { const s = ((S.plan && S.plan.stages) || []).find(x => x.id === id); return s ? s.name : ""; }

// ================================================================ SCHEDULE (admin)
let work = null, workEd = null;
export function vSchedule(view, ctx) {
  const { S, gl, D, can } = ctx;
  if (!S.lists.size) { view.innerHTML = `<div class="panel empty"><b>No event lists yet</b><span>Build the event lists first (Entries → Centre forms), then plan the schedule here.</span><a class="btn" href="#centres">Open Centre forms</a></div>`; return; }
  if (!work || workEd !== S.ed) { work = structuredClone(S.plan || { stages: [], items: {} }); workEd = S.ed; }
  const locked = !can.admin() || ctx.phase() === "archived";
  view.dataset.keep = "1";
  const lists = [...S.lists.values()].sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.key).localeCompare(String(b.key)));
  const label = L => `${L.ev} · ${gl(L.grp)}`;
  const draw = () => {
    const q = (id, L) => work.items[L.key] && work.items[L.key].stage === id;
    const unplaced = lists.filter(L => !work.items[L.key] || !work.stages.some(s => s.id === work.items[L.key].stage));
    const stageOpts = sel => `<option value="">Choose…</option>${work.stages.map(s => `<option value="${esc(s.id)}" ${s.id === sel ? "selected" : ""}>${esc(s.name)}</option>`).join("")}`;
    $("#schStages").innerHTML = work.stages.length ? work.stages.map((s, i) => `<div class="schrow">
        <label class="field" style="flex:1 1 200px"><span>Name</span><input class="txt" data-sname="${i}" value="${esc(s.name)}" maxlength="40" ${locked ? "disabled" : ""}></label>
        <label class="field"><span>Kind</span><select class="txt" data-skind="${i}" ${locked ? "disabled" : ""}><option value="stage" ${s.kind !== "room" ? "selected" : ""}>Stage</option><option value="room" ${s.kind === "room" ? "selected" : ""}>Room (written / drawing)</option></select></label>
        <button class="btn danger" data-sdel="${i}" ${locked ? "disabled" : ""} title="Remove ${esc(s.name)}">Remove</button></div>`).join("")
      : '<p class="muted">No stages yet. Add the stages and rooms used on the day.</p>';
    if (work.stages.length) $("#schStages").insertAdjacentHTML("beforeend", `<p class="small muted" style="margin:6px 0 0">Each event has its own <b>Minutes</b> (per entry on a stage, or for the whole event when everyone writes or draws at once). They are the same minutes as in Auto-plan's event table, so Group I and Group II of an event share them. <b>Fill times</b> uses them, with ${esc(String(A().gap))} minutes between events and no event across lunch (${esc(A().lunchAt)}, ${esc(String(A().lunchMins))} min).</p>`);
    $("#schPlan").innerHTML = work.stages.map(s => {
      const evs = lists.filter(L => q(s.id, L)).sort((a, b) => work.items[a.key].order - work.items[b.key].order);
      return `<section class="card"><div style="display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;justify-content:space-between">
          <h3>${esc(s.name)} <span class="muted small">${s.kind === "room" ? "Room" : "Stage"} · ${evs.length} event(s)</span></h3>
          <div class="filltimes"><label class="field"><span>First start</span><input class="txt" type="time" data-fstart="${esc(s.id)}" value="${esc(s.first || "09:00")}" ${locked ? "disabled" : ""}></label>
          <button class="btn" data-fill="${esc(s.id)}" ${locked || !evs.length ? "disabled" : ""} title="Planned starts one after another, using each event's minutes, ${esc(String(A().gap))} min between events and the lunch break">Fill times</button></div></div>
        ${evs.length ? `<div class="scroll"><table><thead><tr><th class="c">#</th><th>Event</th><th class="c">Entries</th><th>Minutes</th><th>Planned start</th><th class="c">Ends about</th><th>Move to</th><th></th></tr></thead><tbody>
          ${evs.map((L, i) => `<tr><td class="c num">${i + 1}</td><td>${esc(label(L))}${work.items[L.key].panel ? `<div class="small muted">Judges: ${esc(work.items[L.key].panel)}</div>` : ""}</td><td class="c num">${(L.entries || []).length}</td>
            <td style="white-space:nowrap"><input class="in" type="number" min="1" max="240" style="width:4.5em" data-imins="${esc(L.ev)}" value="${esc(minsOf(L))}" aria-label="Minutes for ${esc(L.ev)} (${perWhole(L)})" ${locked ? "disabled" : ""}> <span class="small muted">${perWhole(L)}</span></td>
            <td><input class="in" type="time" data-start="${esc(L.key)}" value="${esc(work.items[L.key].start || "")}" aria-label="Planned start: ${esc(label(L))}" ${locked ? "disabled" : ""}></td>
            <td class="c num" data-end="${esc(L.key)}">${esc(endOf(L))}</td>
            <td><select class="in" data-move="${esc(L.key)}" aria-label="Move ${esc(label(L))}" ${locked ? "disabled" : ""}>${stageOpts(s.id)}<option value="-">Not scheduled</option></select></td>
            <td style="white-space:nowrap"><button class="btn" data-up="${esc(L.key)}" ${locked || i === 0 ? "disabled" : ""} title="Earlier" aria-label="Earlier">↑</button> <button class="btn" data-down="${esc(L.key)}" ${locked || i === evs.length - 1 ? "disabled" : ""} title="Later" aria-label="Later">↓</button></td></tr>`).join("")}
          </tbody></table></div>` : '<p class="muted">Nothing on this stage yet. Add events from "Not scheduled" below.</p>'}</section>`;
    }).join("") + `<section class="card"><h3>Not scheduled <span class="muted small">${unplaced.length} event(s)</span></h3>
      ${unplaced.length ? `<div class="scroll"><table><thead><tr><th>Event</th><th class="c">Entries</th><th>Put on</th></tr></thead><tbody>
        ${unplaced.map(L => `<tr><td>${esc(label(L))}</td><td class="c num">${(L.entries || []).length}</td><td><select class="in" data-move="${esc(L.key)}" aria-label="Put ${esc(label(L))} on a stage" ${locked || !work.stages.length ? "disabled" : ""}>${stageOpts("")}</select></td></tr>`).join("")}</tbody></table></div>`
        : '<p class="muted">Every event is on a stage or in a room.</p>'}</section>`;
    $("#schCount").textContent = `${lists.length - unplaced.length} of ${lists.length} events scheduled`;
  };
  // ---------------- Auto-plan settings
  const cfgEvents = () => (ctx.cfg().events || []);
  // Each event's own minutes (shared with Auto-plan's event table): per entry on a stage, or the whole event
  // when everyone writes or draws at once ("Room" in Auto-plan). Group I and Group II of an event share them.
  const evSet = L => A().events[L.ev] || { where: "stage", mins: 6 };
  const minsOf = L => evSet(L).mins || 6;
  const perWhole = L => (evSet(L).where === "room" ? "whole event" : "per entry");
  const durOf = L => (evSet(L).where === "room" ? minsOf(L) : Math.max(1, (L.entries || []).length) * minsOf(L));
  const clock = m => new Date(2000, 0, 1, Math.floor(m / 60) % 24, m % 60).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });   // same style as the time boxes
  const endOf = L => { const st = work.items[L.key] && work.items[L.key].start; return st ? clock(toMin(st) + durOf(L)) : "–"; };
  const entriesOf = name => lists.filter(L => L.ev === name).reduce((n, L) => n + (L.entries || []).length, 0);
  const A = () => (work.auto = normalise(work.auto, ctx.cfg()));
  const dis = locked ? "disabled" : "";
  const rulesJudges = name => { const e = cfgEvents().find(x => x.name === name); return e && Number(e.judges) === 1 ? 1 : 2; };
  const drawAuto = () => {
    const a = A(), evs = cfgEvents();
    const wasOpen = !!(document.querySelector("#apSettings details.apev") || {}).open;   // keep the event table open while editing it
    const num = (k, label, min, max, hint = "") => `<label class="field"><span>${label}</span><input class="txt" type="number" min="${min}" max="${max}" data-a="${k}" value="${esc(a[k])}" ${dis}>${hint ? `<small class="muted">${hint}</small>` : ""}</label>`;
    const time = (k, label) => `<label class="field"><span>${label}</span><input class="txt" type="time" data-a="${k}" value="${esc(a[k])}" ${dis}></label>`;
    const sel = (name, f, val, opts) => `<select class="in" data-aev="${esc(name)}" data-af="${f}" aria-label="${esc(name)}: ${f === "panel" ? "judging panel" : f}" ${dis}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === val ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const panelOpts = [["", "Marked later (no live judges)"], ...a.panels.map(p => [p.name, p.name])];
    const rows = ["first", "middle", "last"].flatMap(part => evs.filter(e => a.events[e.name].part === part)).map(e => {
      const x = a.events[e.name], n = entriesOf(e.name);
      return `<tr${n ? "" : ' class="muted"'}><td>${esc(e.name)}${e.type === "team" ? ' <span class="small muted">(team)</span>' : ""}</td>
        <td>${sel(e.name, "part", x.part, [["first", "First"], ["middle", "Middle"], ["last", "Last"]])}</td>
        <td>${sel(e.name, "where", x.where, [["stage", "Stage"], ["room", "Room"]])}</td>
        <td><input class="in" type="number" min="1" max="240" style="width:5.5em" data-aev="${esc(e.name)}" data-af="mins" value="${esc(x.mins)}" aria-label="${esc(e.name)}: minutes" ${dis}> <span class="small muted">${x.where === "room" ? "whole event" : "per entry"}</span></td>
        <td>${sel(e.name, "panel", x.panel, panelOpts)}</td>
        <td class="c num">${n || "–"}</td></tr>`;
    }).join("");
    // Judging panels: one row per kind of panel
    const evsOf = p => evs.filter(e => a.events[e.name].panel === p.name);
    const totalJudges = a.panels.filter(p => evsOf(p).some(e => entriesOf(e.name))).reduce((n, p) => n + p.count * p.judges, 0);
    const prow = (p, i) => {
      const list = evsOf(p), differ = list.filter(e => rulesJudges(e.name) !== p.judges);
      return `<tr><td><input class="in" maxlength="40" style="width:12em" data-pn="${i}" data-pf="name" value="${esc(p.name)}" aria-label="Panel name" ${dis}></td>
        <td><input class="in" type="number" min="1" max="${MAX_PANELS}" style="width:4.5em" data-pn="${i}" data-pf="count" value="${esc(p.count)}" aria-label="${esc(p.name)}: how many panels" ${dis}></td>
        <td><input class="in" type="number" min="1" max="${MAX_JUDGES}" style="width:4.5em" data-pn="${i}" data-pf="judges" value="${esc(p.judges)}" aria-label="${esc(p.name)}: judges in each panel" ${dis}>
          ${differ.length ? `<div class="small" style="color:var(--warn)">Rules screen: ${rulesJudges(differ[0].name)} judge(s) for ${differ.length === list.length ? "these events" : esc(differ.map(e => e.name).join(", "))}</div>` : ""}</td>
        <td class="small">${list.length ? esc(list.map(e => e.name).join(", ")) : '<span class="muted">No events yet – choose this panel in the event table below</span>'}</td>
        <td><button class="btn danger" data-prm="${i}" style="padding:2px 8px" ${dis} title="Remove ${esc(p.name)}">Remove</button></td></tr>`;
    };
    $("#apSettings").innerHTML = `<div class="apgrid">
        ${num("stages", "Stages available", 1, 12, "maximum number of stages")}
        ${num("rooms", "Rooms for written &amp; drawing events", 0, 12, "0 = run them on the stages")}
        ${time("start", "Day starts")}
        ${time("lunchAt", "Lunch at")}
        ${num("lunchMins", "Lunch break (minutes)", 0, 180, "0 = no break")}
        ${num("gap", "Minutes between events on a stage", 0, 60, "for clearing the stage")}
        ${num("buffer", "Minimum minutes between a participant's events", 0, 120, "time to change and move")}
      </div>
      <label class="apchk"><input type="checkbox" data-ab="firstBarrier" ${a.firstBarrier ? "checked" : ""} ${dis}> <span><b>First</b> events finish on every stage before any <b>Middle</b> event starts on a stage</span></label>
      <label class="apchk"><input type="checkbox" data-ab="lastBarrier" ${a.lastBarrier ? "checked" : ""} ${dis}> <span><b>Last</b> events start only after every <b>First</b> and <b>Middle</b> event on the stages has finished</span></label>
      <h4 class="aph">Judging panels <span class="muted small">· ${totalJudges} judge(s) needed in all</span></h4>
      <p class="small muted" style="margin:0 0 6px">A panel judges one event at a time. If you have more than one panel of a kind (e.g. 2 Speech panels), set <b>How many panels</b>: their events are shared between them and can run side by side. Choose each event's panel in the event table below.</p>
      <div class="scroll"><table><thead><tr><th>Panel</th><th>How many panels</th><th>Judges in each panel</th><th>Events</th><th></th></tr></thead><tbody>${a.panels.map(prow).join("") || '<tr><td colspan="5" class="muted">No judging panels. Add one below.</td></tr>'}</tbody></table></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin:6px 0 4px">
        <label class="field"><span>New panel</span><input class="txt" id="apNewPanel" maxlength="40" placeholder="e.g. Speech – English" ${dis}></label>
        <button class="btn" id="apAddPanel" ${dis}>+ Add panel</button></div>
      <label class="apchk"><input type="checkbox" data-ab="keepPanels" ${a.keepPanels ? "checked" : ""} ${dis}> <span>Keep each judging panel on one stage (judges don't have to move)</span></label>
      <details class="apev"${wasOpen ? " open" : ""}><summary>Event order, timing and judges <span class="muted small">· First, then Middle, then Last on every stage</span></summary>
        <div class="scroll"><table><thead><tr><th>Event</th><th>Part</th><th>Where</th><th>Minutes</th><th>Judging panel</th><th class="c">Entries</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="small muted">Minutes on a stage are per entry (performance plus getting on and off). In a room the whole event runs at once, so the minutes are for the whole event (including the 10 minutes when the topic is given). Written and drawing events are usually <b>marked later</b>, so they need no live judges.</p></details>`;
  };
  const showReport = r => {
    const rp = r.report, late = rp.finishMins > 21 * 60;
    const pe = rp.partEnds || {};
    const venues = rp.venues.map(v => `<tr><td>${esc(v.name)}</td><td>${v.kind === "room" ? "Room" : "Stage"}</td><td class="c num">${v.events}</td><td class="c num">${esc(v.end || "–")}</td></tr>`).join("");
    const tips = [];
    if (rp.pastMidnight) tips.push("The day would run <b>past midnight</b>, so planned times after midnight show as early-morning times.");
    if (late || rp.pastMidnight) tips.push(`To finish earlier: add a stage (${work.stages.filter(s => s.kind === "stage").length} now), untick the second box so team events can start while individual events are still running, or lower the minutes per entry.`);
    // the panel that finishes last among the individual (Middle) events holds up the team events after it
    const slow = (rp.panels || []).filter(x => x.parts.includes("middle")).sort((a, b) => b.toMins - a.toMins)[0];
    const slowKind = slow && (rp.kinds || []).find(k => k.name === slow.kind);
    if ((late || rp.pastMidnight) && slow && slow.events > 2 && slowKind) tips.push(`The <b>${esc(slow.name)}</b> judges have ${slow.events} events back to back (${esc(slow.from)}–${esc(slow.to)}) and set the pace. One more ${esc(slowKind.name)} panel (How many panels: ${slowKind.count + 1}) would shorten the day more than another stage.`);
    const differ = (rp.kinds || []).filter(k => k.events && k.rulesDiffer.length);
    if (differ.length) tips.push(`Judges in each panel differ from the Rules screen for: ${differ.map(k => `<b>${esc(k.name)}</b> (${k.judges} here)`).join(", ")}. Marks entry follows the Rules screen (1 or 2 judges per event). Change one of them so they match.`);
    if (rp.unplaced.length) tips.push(`${rp.unplaced.length} event(s) could not be placed without a clash; they are under "Not scheduled". Add a stage or lower the buffer, then try again.`);
    const kindRows = (rp.kinds || []).filter(k => k.events).map(k => `${esc(k.name)}: ${k.used} panel${k.used === 1 ? "" : "s"} × ${k.judges}`).join(" · ");
    $("#apOut").innerHTML = `<div class="banner ${rp.unplaced.length ? "bad" : late || rp.pastMidnight ? "warn" : "ok"}" style="display:block">
        <b>Planned ${rp.placed} events. Estimated finish ${esc(rp.finish)}${rp.pastMidnight ? " (after midnight)" : ""}.</b>
        ${rp.clashes === 0 ? "No participant or judging panel is in two events at once." : `<b>${rp.clashes} clash(es) – please report this.</b>`}
        ${pe.first ? `First events end ${esc(pe.first)}. ` : ""}${pe.middle ? `Middle events end ${esc(pe.middle)}. ` : ""}${pe.last ? `Last events end ${esc(pe.last)}.` : ""}
        ${rp.judgesNeeded ? `<br>Judges needed: <b>${rp.judgesNeeded}</b> (${kindRows}).` : ""}
        ${tips.map(t => `<br>${t}`).join("")}
        ${rp.skipped.length ? `<br><span class="small">${rp.skipped.length} event(s) with no entries were left out.</span>` : ""}
        <br><b>Nothing is saved yet.</b> Check the plan below, move events if needed, then press <b>Save and publish</b>.</div>
      <div class="scroll" style="margin-top:8px"><table><thead><tr><th>Stage / room</th><th>Kind</th><th class="c">Events</th><th class="c">Ends</th></tr></thead><tbody>${venues}</tbody></table></div>
      ${(rp.panels || []).length ? `<div class="scroll" style="margin-top:8px"><table><thead><tr><th>Judging panel</th><th class="c">Events</th><th class="c">From</th><th class="c">To</th><th>Where</th></tr></thead><tbody>${rp.panels.map(x => `<tr><td>${esc(x.name)}</td><td class="c num">${x.events}</td><td class="c num">${esc(x.from)}</td><td class="c num">${esc(x.to)}</td><td>${esc(x.where.join(", "))}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ${rp.busiest.length ? `<p class="small muted">Busiest participants (chest number: events): ${rp.busiest.map(([c, n]) => `${esc(c)}: ${n}`).join(" · ")}</p>` : ""}`;
  };
  const fillTimes = s => {
    const a = A(), l0 = toMin(a.lunchAt), l1 = l0 + (a.lunchMins || 0);
    let t = toMin(s.first || "09:00");
    lists.filter(L => work.items[L.key] && work.items[L.key].stage === s.id).sort((x, y) => work.items[x.key].order - work.items[y.key].order)
      .forEach(L => {
        const d = durOf(L);
        if (a.lunchMins > 0 && t < l1 && l0 < t + d) t = l1;   // nothing runs across lunch
        work.items[L.key].start = toHHMM(t); t += d + (a.gap || 0);
      });
  };
  const renumber = id => lists.filter(L => work.items[L.key] && work.items[L.key].stage === id)
    .sort((a, b) => work.items[a.key].order - work.items[b.key].order).forEach((L, i) => { work.items[L.key].order = i + 1; });
  const pub = S.plan && S.plan.at ? `Last saved ${new Date(S.plan.at.toDate ? S.plan.at.toDate() : S.plan.at).toLocaleString()}.` : "Not saved yet.";
  view.innerHTML = `<div class="view">
    <div class="vhead"><div><h2>Schedule</h2><p>Add the stages and rooms, put each event on one in running order, and give planned start times. Saving also updates the participants' "My Kalamela" page. You can change it on the day too (for example if a stage runs late).</p></div>
      <div class="actions"><span class="muted small" id="schCount"></span><button class="btn" id="schReset" ${locked ? "disabled" : ""}>Undo unsaved changes</button><button class="btn primary" id="schSave" ${locked ? "disabled" : ""}>Save and publish</button></div></div>
    ${locked && can.admin() ? '<div class="banner info">This year is archived, so the schedule is read-only.</div>' : ""}
    <section class="card" id="apCard"><h3>Auto-plan</h3>
      <p>Fills in the stages, running order and planned times below from the event lists. Nobody is put in two events at the same time (team members included), no judging panel has two events at once, and each stage runs its <b>First</b> events, then <b>Middle</b>, then <b>Last</b>. Set the options, press <b>Auto-plan</b>, check the result, then <b>Save and publish</b>. The settings are saved with the schedule for next year.</p>
      <div id="apSettings"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn primary" id="apRun" ${locked ? "disabled" : ""}>Auto-plan the schedule</button><button class="btn" id="apDefaults" ${locked ? "disabled" : ""}>Reset these settings to defaults</button></div>
      <div id="apOut" aria-live="polite"></div></section>
    <section class="card"><h3>Stages and rooms</h3><div id="schStages"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" id="addStage" ${locked ? "disabled" : ""}>+ Add stage</button><button class="btn" id="addRoom" ${locked ? "disabled" : ""}>+ Add room</button></div>
      <p class="small muted">${esc(pub)} Participants' page: <a href="me.html" target="_blank" rel="noopener">me.html</a></p></section>
    <div id="schPlan" style="display:grid;gap:14px"></div></div>`;
  const newId = () => { let n = 1; while (work.stages.some(s => s.id === "s" + n)) n++; return "s" + n; };
  $("#addStage").onclick = () => { work.stages.push({ id: newId(), name: `Stage ${work.stages.filter(s => s.kind !== "room").length + 1}`, kind: "stage" }); draw(); };
  $("#addRoom").onclick = () => { work.stages.push({ id: newId(), name: `Room ${work.stages.filter(s => s.kind === "room").length + 1}`, kind: "room" }); draw(); };
  view.oninput = e => {
    if (view.dataset.v !== "schedule") return;
    const t = e.target, d = t.dataset;
    if (d.a) { const a = A(); a[d.a] = t.type === "number" ? Number(t.value) : t.value; return; }
    if (d.aev && d.af === "mins") { A().events[d.aev].mins = Number(t.value); return; }
    if (d.pn !== undefined && d.pf !== "name") { A().panels[+d.pn][d.pf] = Number(t.value); return; }
    if (d.sname) work.stages[+d.sname].name = t.value.slice(0, 40);
    if (d.start) { work.items[d.start].start = t.value; const s = work.stages.find(x => x.id === work.items[d.start].stage); if (s) s.filled = false; }
    if (d.fstart) work.stages.find(s => s.id === d.fstart).first = t.value;
    if (d.start) { const L = lists.find(x => x.key === d.start), c = view.querySelector(`[data-end="${CSS.escape(d.start)}"]`); if (L && c) c.textContent = endOf(L); }
  };
  view.onchange = e => {
    if (view.dataset.v !== "schedule") return;
    const t = e.target, d = t.dataset;
    if (d.a) { A(); work.auto = normalise(work.auto, ctx.cfg()); for (const st of work.stages) if (st.filled) fillTimes(st); drawAuto(); draw(); return; }
    if (d.ab) { A()[d.ab] = t.checked; return; }
    if (d.aev) { const x = A().events[d.aev]; if (d.af === "mins") x.mins = Number(t.value); else x[d.af] = t.value; work.auto = normalise(work.auto, ctx.cfg()); drawAuto(); draw(); return; }
    if (d.pn !== undefined) {
      const a = A(), p = a.panels[+d.pn];
      if (d.pf === "name") {
        const nn = t.value.replace(/\s+/g, " ").trim().slice(0, 40);
        if (!nn) { toast("A panel needs a name.", "bad"); drawAuto(); return; }
        if (a.panels.some((q, j) => j !== +d.pn && q.name.toLowerCase() === nn.toLowerCase())) { toast(`There is already a panel called ${nn}.`, "bad"); drawAuto(); return; }
        for (const x of Object.values(a.events)) if (x.panel === p.name) x.panel = nn;   // renaming keeps its events
        p.name = nn;
      } else p[d.pf] = Number(t.value);
      work.auto = normalise(work.auto, ctx.cfg()); drawAuto(); return;
    }
    if (d.imins !== undefined) {   // an event's minutes, typed in a stage's list: same setting as in Auto-plan's event table
      const x = A().events[d.imins]; if (!x) return;
      x.mins = Math.max(1, Math.min(240, Math.round(Number(t.value)) || x.mins));
      work.auto = normalise(work.auto, ctx.cfg());
      for (const s of work.stages) if (s.filled && lists.some(L => L.ev === d.imins && work.items[L.key] && work.items[L.key].stage === s.id)) fillTimes(s);
      drawAuto(); draw(); return;
    }
    if (d.skind) { work.stages[+d.skind].kind = t.value; draw(); }
    if (d.move) {
      const old = work.items[d.move];
      if (t.value === "-" || !t.value) delete work.items[d.move];
      else { const max = Math.max(0, ...Object.values(work.items).filter(x => x.stage === t.value).map(x => x.order || 0)); work.items[d.move] = { stage: t.value, order: max + 1, start: "" }; }
      if (old) renumber(old.stage); draw();
    }
  };
  view.onclick = e => {
    if (view.dataset.v !== "schedule") return;
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    if (b.id === "apAddPanel") {
      const a = A(), nn = ($("#apNewPanel").value || "").replace(/\s+/g, " ").trim().slice(0, 40);
      if (!nn) return toast("Type a name for the new panel.", "bad");
      if (a.panels.some(q => q.name.toLowerCase() === nn.toLowerCase())) return toast(`There is already a panel called ${nn}.`, "bad");
      a.panels.push({ name: nn, count: 1, judges: 2 }); drawAuto();
      toast(`${nn} added. Choose it for its events in the event table.`); return;
    }
    if (d.prm !== undefined) {
      const a = A(), p = a.panels[+d.prm], n = Object.values(a.events).filter(x => x.panel === p.name).length;
      for (const x of Object.values(a.events)) if (x.panel === p.name) x.panel = "";
      a.panels.splice(+d.prm, 1); work.auto = { ...a, panels: a.panels }; drawAuto();
      toast(n ? `${p.name} removed. Its ${n} event(s) are now "marked later" – choose another panel for them if they have live judges.` : `${p.name} removed.`); return;
    }
    if (d.sdel !== undefined) { const s = work.stages[+d.sdel]; for (const [k, v] of Object.entries(work.items)) if (v.stage === s.id) delete work.items[k]; work.stages.splice(+d.sdel, 1); draw(); }
    if (d.up || d.down) {
      const key = d.up || d.down, it = work.items[key], sibs = lists.filter(L => work.items[L.key] && work.items[L.key].stage === it.stage).sort((a, b) => work.items[a.key].order - work.items[b.key].order);
      const i = sibs.findIndex(L => L.key === key), j = i + (d.up ? -1 : 1);
      if (sibs[j]) { const o = work.items[sibs[j].key].order; work.items[sibs[j].key].order = it.order; it.order = o; }
      const s = work.stages.find(x => x.id === it.stage);
      if (s && s.filled) fillTimes(s); else if (sibs.some(L => work.items[L.key].start)) toast('Order changed. Press "Fill times" to update the planned times.');
      draw();
    }
    if (d.fill) { const s = work.stages.find(x => x.id === d.fill); fillTimes(s); s.filled = true; draw(); toast(`Times filled for ${s.name} using each event's minutes. Moving events or changing minutes now updates them too.`); }
  };
  $("#schReset").onclick = () => { work = structuredClone(S.plan || { stages: [], items: {} }); drawAuto(); $("#apOut").innerHTML = ""; draw(); };
  $("#apDefaults").onclick = () => { work.auto = normalise({}, ctx.cfg()); drawAuto(); toast("Auto-plan settings set back to the defaults (not saved yet)."); };
  $("#apRun").onclick = async () => {
    if (Object.keys(work.items).length && !(await confirmBox($("#apCard"), { title: "Replace the current schedule?", body: "Auto-plan replaces the stages, running order and planned times below. Nothing is saved until you press Save and publish; Undo unsaved changes brings back the saved schedule.", confirmLabel: "Replace and plan" }))) return;
    const r = autoPlan(lists, ctx.cfg(), A(), work.stages);
    work.stages = r.stages; work.items = r.items; work.auto = r.settings;
    draw(); showReport(r); $("#apOut").scrollIntoView({ block: "nearest" });
  };
  $("#schSave").onclick = async () => {
    if (work.stages.some(s => !s.name.trim())) return toast("Every stage or room needs a name.", "bad");
    const btn = $("#schSave"); btn.disabled = true;
    try {
      const plan = { stages: work.stages.map(s => ({ id: s.id, name: s.name.trim(), kind: s.kind === "room" ? "room" : "stage", first: s.first || "", perEntry: s.perEntry || 6, filled: !!s.filled })), items: work.items };
      if (work.auto) plan.auto = normalise(work.auto, ctx.cfg());
      let settingsLost = false;
      try { await D.savePlan(S.ed, plan); }
      catch (e) {
        if (!plan.auto || !/permission/i.test(String(e && (e.code || e.message)))) throw e;
        delete plan.auto; await D.savePlan(S.ed, plan); settingsLost = true;   // older security rules: save the schedule without the Auto-plan settings
      }
      const n = await D.publishPublic(S.ed, ...publicData(S, plan, ctx));
      if (settingsLost) toast(`Schedule saved and participants' page updated, but the Auto-plan settings were not saved: publish the updated firestore.rules in Firebase (ADMIN_GUIDE.md, A5).`, "bad");
      else toast(`Schedule saved. Participants' page updated for ${n} chest numbers.`);
    } catch (e) { console.error(e); toast("Couldn't save the schedule. Check the connection and try again.", "bad"); }
    btn.disabled = false;
  };
  view._refresh = () => {}; drawAuto(); draw();
}

/** What the participant page may show: event names, groups, stages, order, planned times and chest → events.
 *  Built from the event lists; nothing personal (no names, dates of birth, phones or photos). */
export function publicData(S, plan, ctx) {
  const c = ctx.cfg(), items = [], chests = {};
  for (const L of S.lists.values()) {
    const it = plan.items[L.key];
    items.push({ key: L.key, ev: L.ev, grp: ctx.gl(L.grp), stage: it ? it.stage : "", order: it ? it.order : 0, start: it ? it.start || "" : "", n: (L.entries || []).length });
    for (const e of L.entries || []) {
      const ids = e.members ? e.members.map(m => String(m.chest || "")).filter(Boolean) : [String(e.id || "")];
      for (const id of ids) if (/^\d+$/.test(id)) (chests[id] ||= []).includes(L.key) || chests[id].push(L.key);
    }
  }
  const meta = { name: (S.edition && S.edition.name) || S.ed, date: c.eventDate || "", venue: c.venue || "",
    stages: plan.stages.map(s => ({ id: s.id, name: s.name, kind: s.kind })), items };
  return [meta, chests];
}

// ================================================================ STAGE (stage managers)
let openKey = null;
/** The stages this person may run: a stage manager limited under Team & roles gets only those; everyone else (and a
 *  stage manager with none ticked) gets every stage. */
export function myStageList(S) {
  const all = (S.plan && S.plan.stages) || [];
  const mine = S.role === "stage" && Array.isArray(S.myStages) && S.myStages.length ? S.myStages : null;
  return mine ? all.filter(s => mine.includes(s.id)) : all;
}
// ---------------- participant timers (open stage): one ticker for the whole page
let ticker = null, editTimes = null;
function startTicker(view) {
  if (ticker) return;
  ticker = setInterval(() => {
    const states = T.allStates(); let running = false; const due = new Map();   // alerts due this second, grouped
    for (const eid of Object.keys(states)) {
      const r = T.tick(eid); if (!r) continue;
      if (!r.t.end) running = true;
      for (const a of r.alerts) {
        const msg = a.kind === "warn" ? `${a.p.warn} minute${a.p.warn > 1 ? "s" : ""} left` : a.kind === "up" ? "TIME UP" : a.nextP && !a.nextP.auto ? `${a.p.label} over – call to stage` : `${a.p.label} over – ${a.nextP ? a.nextP.label.toLowerCase() + " started" : ""}`;
        const k = a.kind + "|" + a.t.ev + "|" + msg; if (!due.has(k)) due.set(k, { kind: a.kind, ev: a.t.ev, msg, chests: [] }); due.get(k).chests.push(a.t.chest);
      }
    }
    if (due.size) {
      const list = [...due.values()], worst = list.find(x => x.kind !== "warn") || list[0];
      T.ring(worst.kind);
      toast(list.map(x => `${x.ev} – chest ${x.chests.join(", ")}: ${x.msg}`).join(" · "), worst.kind === "warn" ? "" : "bad");
    }
    T.keepAwake(running);
    if (view.dataset.v !== "stage") return;
    for (const box of view.querySelectorAll("[data-teid]")) box.innerHTML = T.timerHtml(box.dataset.teid, box.dataset.tev, box.dataset.tchest, box.dataset.tw === "1");
    const strip = view.querySelector("#timerStrip"); if (strip) strip.innerHTML = stripHtml(view._stageEids || new Set());
  }, 1000);
}
/** Alert strip at the top of the Stage screen: timers on this stage that need attention, most urgent first. */
function stripHtml(eids) {
  const now = Date.now(), rows = [];
  for (const [eid, t] of Object.entries(T.allStates())) {
    if (!eids.has(eid) || t.end) continue;
    const r = T.tick(eid, now); if (!r) continue;
    const kind = r.over ? "over" : r.t.wait ? "wait" : r.warn ? "warn" : "run";
    rows.push({ eid, t, r, kind, rank: { over: 0, wait: 1, warn: 2, run: 3 }[kind] });
  }
  if (!rows.length) return "";
  rows.sort((a, b) => a.rank - b.rank || a.r.left - b.r.left);
  const need = rows.filter(x => x.kind !== "run");
  return `<div class="tstrip${need.length ? " alert" : ""}"><b>${rows.length} timer${rows.length > 1 ? "s" : ""} running${need.length ? ` · ${need.length} need${need.length > 1 ? "" : "s"} you` : ""}</b>
    ${rows.slice(0, 8).map(x => `<span class="tchip ${x.kind}">${esc(x.t.chest)} · ${x.kind === "over" ? "TIME UP" : x.kind === "wait" ? "call to stage" : T.mmss(x.r.left)}</span>`).join("")}${rows.length > 8 ? `<span class="muted">+${rows.length - 8} more</span>` : ""}</div>`;
}
export function vStage(view, ctx) {
  const { S, gl, D } = ctx;
  T.useEdition(S.ed); startTicker(view);
  const stages = myStageList(S);
  if (!(S.plan && S.plan.stages || []).length) { view.innerHTML = `<div class="panel empty"><b>No schedule yet</b><span>The admin sets up stages and the running order under Settings → Schedule.</span></div>`; return; }
  if (!stages.length) { view.innerHTML = `<div class="panel empty"><b>No stage given to you yet</b><span>The admin chooses which stages you manage under Settings → Team &amp; roles. Ask them to tick your stage, then this page updates by itself.</span></div>`; return; }
  let sid = store.get("stage"); if (!stages.some(s => s.id === sid)) sid = stages[0].id;
  const queue = stageQueue(S, sid), items = S.plan.items;
  const st = L => stageStatusOf(S, L.key);
  const active = queue.find(L => st(L) === "active");
  const lastIdx = Math.max(-1, ...queue.map((L, i) => st(L) !== "pending" ? i : -1));
  const next = active ? queue.slice(queue.indexOf(active) + 1).find(L => st(L) === "pending") : queue.slice(lastIdx + 1).find(L => st(L) === "pending") || queue.find(L => st(L) === "pending");
  if (!openKey || !queue.some(L => L.key === openKey)) openKey = (active || next || queue[0] || {}).key || null;
  const done = queue.filter(L => st(L) === "done").length;
  const attOf = eid => (S.att.get(eid) || {}).att || "";
  const writable = ctx.phase() !== "archived";
  /** Timer settings for an event (phases and minutes) and "start for everyone present". */
  const timesBar = L => {
    const ph = T.phasesFor(L.ev), editing = editTimes === L.ev;
    if (editing) return `<div class="ttimes edit"><b>Timer for ${esc(L.ev)}</b> <span class="small muted">(this phone; Group I and II share it)</span>
      ${ph.map((p, i) => `<div class="tphase"><label class="field"><span>Step ${i + 1}</span><input class="txt" data-tpl="${i}" value="${esc(p.label)}" maxlength="40"></label>
        <label class="field"><span>Minutes</span><input class="txt" type="number" min="0.5" max="240" step="0.5" data-tpm="${i}" value="${esc(p.mins)}" style="width:6em"></label>
        <label class="field"><span>Warn before end</span><input class="txt" type="number" min="0" max="60" data-tpw="${i}" value="${esc(p.warn)}" style="width:6em"></label></div>`).join("")}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-tsave="${esc(L.ev)}">Save</button><button class="btn" data-tdefault="${esc(L.ev)}">Use the Manual's times</button><button class="btn" data-tcancel="1">Cancel</button></div></div>`;
    const ready = (L.entries || []).filter(e => attOf(e.eid) !== "Absent" && !T.allStates()[e.eid]).length;
    return `<div class="ttimes"><span>⏱ <b>Timer:</b> ${esc(T.phaseSummary(ph))}</span>
      ${writable ? `<button class="linkbtn" data-tedit="${esc(L.ev)}">Change</button>${ready > 1 ? `<button class="btn" data-tall="${esc(L.key)}" title="For events where everyone starts together">Start for all ${ready} not started</button>` : ""}` : ""}
      <button class="linkbtn" data-tsound="1">${T.isSoundOn() ? "🔔 Sound on" : "🔕 Sound off"}</button></div>`;
  };
  const card = L => {
    const s = st(L), entries = L.entries || [], pres = entries.filter(e => attOf(e.eid) === "Present").length, abs = entries.filter(e => attOf(e.eid) === "Absent").length;
    const tag = L === active ? '<span class="pill s-ready">On stage now</span>' : L === next ? '<span class="pill s-verify">Next</span>' : statusPill(s);
    const btns = !writable ? "" : s === "pending" ? `<button class="btn primary" data-go="active" data-key="${esc(L.key)}">Start</button>`
      : s === "active" ? `<button class="btn primary" data-go="done" data-key="${esc(L.key)}">Mark completed</button>`
      : `<button class="btn" data-go="active" data-key="${esc(L.key)}">Reopen</button>`;
    const open = L.key === openKey;
    return `<article class="stagecard ${s}${L === active ? " now" : ""}" data-key="${esc(L.key)}">
      <div class="sc-head"><button class="sc-toggle" data-open="${esc(L.key)}" aria-expanded="${open}">
          <span class="sc-ord">${items[L.key].order}</span>
          <span class="sc-title"><b>${esc(L.ev)}</b> <span class="muted">· ${esc(gl(L.grp))}</span><br><span class="small muted">${items[L.key].start ? "Planned " + esc(items[L.key].start) + " · " : ""}${entries.length} ${L.grp === "Team" ? "team(s)" : "entries"} · ${pres} present · ${abs} absent · ${entries.length - pres - abs} pending</span></span></button>
        <span class="sc-right">${tag}${btns}</span></div>
      ${open ? `<div class="sc-body">${timesBar(L)}${entries.length ? entries.map(e => {
          const a = attOf(e.eid), mem = e.members ? `<div class="small muted">${e.members.map(m => esc(m.chest || "?")).join(", ")}</div>` : "";
          return `<div class="attrow"><div><span class="chestno">${esc(e.id)}</span> <span class="small muted">${esc(e.name || "")}</span>${mem}</div>
            <div class="seg" role="group" aria-label="Attendance chest ${esc(e.id)}">${["", "Present", "Absent"].map(v => `<button class="${a === v ? "on " + (v || "pend").toLowerCase() : ""}" data-att="${v}" data-eid="${esc(e.eid)}" ${writable ? "" : "disabled"} aria-pressed="${a === v}">${v || "Pending"}</button>`).join("")}</div>
            ${a === "Absent" ? "" : `<div class="ttimer" data-teid="${esc(e.eid)}" data-tev="${esc(L.ev)}" data-tchest="${esc(e.id)}" data-tw="${writable ? 1 : 0}">${T.timerHtml(e.eid, L.ev, e.id, writable)}</div>`}</div>`;
        }).join("") : '<p class="muted">No entries in this event.</p>'}</div>` : ""}
    </article>`;
  };
  view.innerHTML = `<div class="view">
    <div class="vhead"><div><h2>Stage</h2><p>Your stage's running order. Press <b>Start</b> when an event begins and <b>Mark completed</b> when it ends; participants see this live on their phones. Mark each entry Present or Absent as they're called.</p></div></div>
    <div class="picker"><label class="field" style="flex:1 1 240px;max-width:360px"><span>Stage or room${stages.length < ((S.plan && S.plan.stages) || []).length ? " (the ones given to you)" : ""}</span><select class="txt" id="stagePick" ${stages.length === 1 ? "disabled" : ""}>${stages.map(s => `<option value="${esc(s.id)}" ${s.id === sid ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <span class="muted">${done} of ${queue.length} completed</span></div>
    ${active ? `<section class="stage-focus"><div><div class="small" style="font-weight:700;text-transform:uppercase;letter-spacing:.06em">Live now · ${esc(stages.find(s=>s.id===sid)?.name || 'Stage')}</div><h3>${esc(active.ev)} · ${esc(gl(active.grp))}</h3><div class="focus-meta">${(active.entries||[]).length} entries · ${active.entries.filter(e=>attOf(e.eid)==="Present").length} present · ${active.entries.filter(e=>attOf(e.eid)==="Absent").length} absent</div>${next?`<div class="focus-meta">Up next: <b>${esc(next.ev)} · ${esc(gl(next.grp))}</b></div>`:''}</div><span class="pill s-ready">In progress</span></section>`
      : next ? `<section class="stage-focus" style="border-color:var(--info);background:var(--info-bg)"><div><div class="small" style="font-weight:700;text-transform:uppercase;letter-spacing:.06em">Coming up next</div><h3>${esc(next.ev)} · ${esc(gl(next.grp))}</h3><div class="focus-meta">${next.entries.length} entries · Planned ${esc(items[next.key].start || 'time not set')}</div></div><span class="pill s-verify">Ready to start</span></section>` : queue.length ? '<div class="banner ok">Everything on this stage is completed.</div>' : ""}
    <div id="timerStrip"></div>
    <div class="stage-progress" aria-label="Stage completion"><i style="width:${queue.length ? done/queue.length*100 : 0}%"></i></div><div class="small muted">${done} of ${queue.length} events completed on this stage</div>
    <div class="stagelist">${queue.length ? queue.map(card).join("") : '<div class="panel empty"><b>Nothing scheduled on this stage</b></div>'}</div></div>`;
  view._stageEids = new Set(queue.flatMap(L => (L.entries || []).map(e => e.eid)));
  $("#timerStrip").innerHTML = stripHtml(view._stageEids);
  $("#stagePick").onchange = e => { store.set("stage", e.target.value); openKey = null; vStage(view, ctx); };
  view.onclick = e => {
    if (view.dataset.v !== "stage") return;
    const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
    if (d.open) { openKey = openKey === d.open ? "" : d.open; vStage(view, ctx); return; }
    if (d.go) {
      const jobs = [];
      const isRoom = (stages.find(x => x.id === sid) || {}).kind === "room";   // rooms run several events at once (open stage)
      if (d.go === "active" && !isRoom) for (const L of queue) if (L.key !== d.key && st(L) === "active") { jobs.push([L.key, "done"]); S.status.set(L.key, { status: "done" }); }
      jobs.push([d.key, d.go]); S.status.set(d.key, { status: d.go });
      if (d.go === "done") { const i = queue.findIndex(L => L.key === d.key); const nx = queue.slice(i + 1).find(L => st(L) === "pending"); openKey = nx ? nx.key : d.key; } else openKey = d.key;
      vStage(view, ctx);
      for (const [k, s] of jobs) enqueue("stage-" + k, () => D.setStageStatus(S.ed, k, s)).catch(() => toast("Couldn't save – check the connection.", "bad"));
      return;
    }
    // ---- timers
    const L = d.tall ? queue.find(x => x.key === d.tall) : d.tstart ? queue.find(x => (x.entries || []).some(e => e.eid === d.tstart)) : null;
    const begin = (eid, chest, ev) => {
      T.unlockAudio(); T.start(eid, ev, chest);
      if (attOf(eid) !== "Present") { S.att.set(eid, { att: "Present" }); enqueue("att-" + eid, () => D.saveAtt(S.ed, eid, "Present")).catch(() => {}); }   // came to the stage = present
    };
    const goActive = key => { if (st(queue.find(x => x.key === key)) === "pending") { const isRoom = (stages.find(x => x.id === sid) || {}).kind === "room"; const jobs = [];
      if (!isRoom) for (const x of queue) if (x.key !== key && st(x) === "active") { jobs.push([x.key, "done"]); S.status.set(x.key, { status: "done" }); }
      jobs.push([key, "active"]); S.status.set(key, { status: "active" });
      for (const [k, v] of jobs) enqueue("stage-" + k, () => D.setStageStatus(S.ed, k, v)).catch(() => toast("Couldn't save – check the connection.", "bad")); } };
    if (d.tstart) { begin(d.tstart, d.tchest, d.tev); if (L) goActive(L.key); vStage(view, ctx); return; }
    if (d.tall && L) { for (const e of L.entries || []) if (attOf(e.eid) !== "Absent" && !T.allStates()[e.eid]) begin(e.eid, e.id, L.ev); goActive(L.key); vStage(view, ctx); return; }
    if (d.tnext) { T.unlockAudio(); T.next(d.tnext); vStage(view, ctx); return; }
    if (d.tfinish) { T.finish(d.tfinish); vStage(view, ctx); return; }
    if (d.treset) { T.reset(d.treset); vStage(view, ctx); return; }
    if (d.tsound) { T.setSound(!T.isSoundOn()); vStage(view, ctx); return; }
    const hold = on => { view.dataset.keep = on ? "1" : ""; view._refresh = on ? () => {} : null; };   // don't redraw while times are being typed
    if (d.tedit) { editTimes = d.tedit; hold(true); vStage(view, ctx); return; }
    if (d.tcancel) { editTimes = null; hold(false); vStage(view, ctx); return; }
    if (d.tdefault) { T.setPhases(d.tdefault, null); editTimes = null; hold(false); vStage(view, ctx); toast("Back to the Manual's times."); return; }
    if (d.tsave) {
      const ph = T.phasesFor(d.tsave).map((p, i) => ({ ...p,
        label: (view.querySelector(`[data-tpl="${i}"]`).value || p.label).trim().slice(0, 40),
        mins: Math.max(0.5, Math.min(240, Number(view.querySelector(`[data-tpm="${i}"]`).value) || p.mins)),
        warn: Math.max(0, Math.min(60, Number(view.querySelector(`[data-tpw="${i}"]`).value) || 0)) }));
      T.setPhases(d.tsave, ph); editTimes = null; hold(false); vStage(view, ctx); toast("Timer saved on this phone."); return;
    }
    if (d.eid !== undefined && d.att !== undefined) {
      const v = d.att || null; if (v) S.att.set(d.eid, { att: v }); else S.att.delete(d.eid);
      vStage(view, ctx);
      enqueue("att-" + d.eid, () => D.saveAtt(S.ed, d.eid, v)).catch(() => toast("Couldn't save attendance – check the connection.", "bad"));
    }
  };
}
