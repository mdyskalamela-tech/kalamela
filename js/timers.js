// Stage timers: each participant's own timer, started when they come to the stage ("open stage").
// An event has one or more phases, e.g. Elocution: Preparation 10 min, then Speech 5 min (warning 1 min before the end).
// Timers run on the stage manager's phone from the clock, so they survive a reload and use no database reads or writes.

import { esc } from "./util.js";

// ---------------------------------------------------------------- default phases (Kalamela Manual / Diocese notice)
// warn: minutes before the end to warn (0 = no warning). auto: this phase starts by itself when the previous one ends;
// otherwise the stage manager taps to start it (e.g. a speech starts when the speaker reaches the stage).
const P = (label, mins, warn = 0, auto = false) => ({ label, mins, warn, auto });
const TOPIC = P("Topic given – thinking time", 10);
const RULES = [
  [/^elocution/i, [P("Preparation", 10, 1), P("Speech", 5, 1)]],
  [/^bible reading/i, [P("Finding the passage", 1), P("Reading", 4, 1, true)]],
  [/^poetry recitation|^recitation/i, [P("Recitation", 7, 1)]],
  [/^solo/i, [P("Song", 5, 1)]],
  [/^instrumental/i, [P("Performance", 5, 1)]],
  [/^group song/i, [P("Song", 5, 1)]],
  [/^(essay|story|poem) writing/i, [TOPIC, P("Writing", 30, 5, true)]],
  [/^clay/i, [TOPIC, P("Modelling", 30, 5, true)]],
  [/^pencil drawing/i, [TOPIC, P("Drawing", 30, 5, true)]],
  [/^painting/i, [TOPIC, P("Painting", 45, 5, true)]],
  [/^cartoon/i, [TOPIC, P("Cartoon", 30, 5, true)]],
  [/^quiz/i, [P("Quiz", 30, 5)]],
  [/^margamkali/i, [P("Performance", 10, 1)]],
  [/^choreography/i, [P("Stage setup", 5, 1), P("Performance", 10, 1)]],
  [/^tableau/i, [P("Stage setup", 7, 1), P("Still display", 1)]],
  [/^mime/i, [P("Performance", 8, 1)]],
];
export function defaultPhases(evName) {
  const r = RULES.find(([re]) => re.test(String(evName || "")));
  return (r ? r[1] : [P("Performance", 5, 1)]).map(p => ({ ...p }));
}

// ---------------------------------------------------------------- per-phone storage
const LS = k => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const SAVE = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
let ED = "";
const kState = () => "mk.timers." + ED, kSet = () => "mk.timerset." + ED;
export function useEdition(ed) { ED = ed || ""; }
export const allStates = () => LS(kState()) || {};
const saveStates = s => SAVE(kState(), s);
export function phasesFor(evName) { const c = (LS(kSet()) || {})[evName]; return Array.isArray(c) && c.length ? c : defaultPhases(evName); }
export function setPhases(evName, phases) { const all = LS(kSet()) || {}; if (phases) all[evName] = phases; else delete all[evName]; SAVE(kSet(), all); }

// ---------------------------------------------------------------- state machine
// state: { ev, chest, phase, t0 (ms, start of the current phase), wait (current phase not started yet), end (ms, finished), fired: {"w0":1,"e0":1} }
export function start(eid, evName, chest, now = Date.now()) { const s = allStates(); s[eid] = { ev: evName, chest: String(chest), phase: 0, t0: now, wait: false, fired: {} }; saveStates(s); return s[eid]; }
export function reset(eid) { const s = allStates(); delete s[eid]; saveStates(s); }
export function finish(eid, now = Date.now()) { const s = allStates(); if (s[eid]) { s[eid].end = now; saveStates(s); } }
/** Start the next phase now (used for a phase that waits for the stage manager, or to end a phase early). */
export function next(eid, now = Date.now()) {
  const s = allStates(), t = s[eid]; if (!t || t.end) return;
  const ph = phasesFor(t.ev);
  if (t.wait) { t.wait = false; t.t0 = now; }
  else if (t.phase < ph.length - 1) { t.phase++; t.t0 = now; t.wait = false; }
  else t.end = now;
  saveStates(s);
}
/** Where a timer stands now. Advances automatic phases and reports alerts that have just become due (once each). */
export function tick(eid, now = Date.now()) {
  const s = allStates(), t = s[eid]; if (!t) return null;
  const ph = phasesFor(t.ev); let changed = false; const alerts = [];
  // move through phases whose time has run out
  for (let guard = 0; guard < 10 && !t.end && !t.wait; guard++) {
    const p = ph[t.phase], endAt = t.t0 + p.mins * 60000;
    if (p.warn && p.mins > p.warn && !t.fired["w" + t.phase] && now >= endAt - p.warn * 60000 && now < endAt) { t.fired["w" + t.phase] = 1; changed = true; alerts.push({ kind: "warn", eid, t, p }); }
    if (now < endAt) break;
    if (!t.fired["e" + t.phase]) { t.fired["e" + t.phase] = 1; changed = true; alerts.push({ kind: t.phase === ph.length - 1 ? "up" : "phase", eid, t, p, nextP: ph[t.phase + 1] }); }
    if (t.phase < ph.length - 1) { t.phase++; t.t0 = endAt; t.wait = !ph[t.phase].auto; changed = true; if (t.wait) break; }
    else break;   // last phase over: time up, keeps counting overtime until "Finished"
  }
  if (changed) saveStates(s);
  const p = ph[t.phase], endAt = t.t0 + p.mins * 60000;
  return { t, ph, p, endAt, left: endAt - now, over: !t.wait && !t.end && now >= endAt && t.phase === ph.length - 1, warn: !t.wait && !t.end && p.warn && now >= endAt - p.warn * 60000 && now < endAt, alerts };
}

// ---------------------------------------------------------------- display helpers
export const mmss = ms => { const neg = ms < 0, a = Math.abs(Math.round(ms / 1000)); return `${neg ? "+" : ""}${Math.floor(a / 60)}:${String(a % 60).padStart(2, "0")}`; };
export const clock = ms => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const phaseSummary = ph => ph.map(p => `${p.label} ${p.mins} min`).join(" → ");
/** The timer block shown in a participant's row. */
export function timerHtml(eid, evName, chest, writable, now = Date.now()) {
  const r = tick(eid, now);
  if (!r) return writable ? `<button class="btn tstart" data-tstart="${esc(eid)}" data-tev="${esc(evName)}" data-tchest="${esc(chest)}" title="Start ${esc(chest)}'s timer now">⏱ Start timer</button>` : "";
  const { t, ph, p, endAt } = r;
  if (t.end) return `<div class="tbox done" data-tick="${esc(eid)}"><span class="tlabel">Finished ${esc(clock(t.end))}</span>
    ${writable ? `<button class="linkbtn" data-treset="${esc(eid)}">Reset</button>` : ""}</div>`;
  if (t.wait) return `<div class="tbox wait" data-tick="${esc(eid)}"><span class="tlabel">${esc(ph[t.phase - 1] ? ph[t.phase - 1].label : "")} over – call to stage</span>
    ${writable ? `<button class="btn primary" data-tnext="${esc(eid)}">Start ${esc(p.label.toLowerCase())}</button><button class="linkbtn" data-treset="${esc(eid)}">Reset</button>` : ""}</div>`;
  const cls = r.over ? "over" : r.warn ? "warn" : "run";
  const pct = Math.max(0, Math.min(100, (1 - r.left / (p.mins * 60000)) * 100));
  return `<div class="tbox ${cls}" data-tick="${esc(eid)}">
    <span class="tlabel">${esc(p.label)}${ph.length > 1 ? ` <span class="muted">(${t.phase + 1}/${ph.length})</span>` : ""}</span>
    <span class="tleft" aria-live="off">${r.over ? "TIME UP " + mmss(r.left) : mmss(r.left)}</span>
    <span class="tend small muted">${r.over ? "ended " : "ends "}${esc(clock(endAt))}</span>
    <span class="tbar"><i style="width:${pct}%"></i></span>
    ${writable ? `<span class="tbtns">${t.phase < ph.length - 1 ? `<button class="btn" data-tnext="${esc(eid)}" title="End ${esc(p.label.toLowerCase())} now">Next: ${esc(ph[t.phase + 1].label.toLowerCase())}</button>` : `<button class="btn ${r.over ? "danger" : ""}" data-tfinish="${esc(eid)}">Finished</button>`}<button class="linkbtn" data-treset="${esc(eid)}">Reset</button></span>` : ""}
  </div>`;
}

// ---------------------------------------------------------------- alerts: sound, vibration, screen kept on
let actx = null, soundOn = (LS("mk.timersound") ?? true) !== false;
export const isSoundOn = () => soundOn;
export function setSound(on) { soundOn = !!on; SAVE("mk.timersound", soundOn); if (on) unlockAudio(); }
export function unlockAudio() { try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === "suspended") actx.resume(); } catch {} }
function beep(times, freq) {
  if (!soundOn || !actx) return;
  try { for (let i = 0; i < times; i++) { const o = actx.createOscillator(), g = actx.createGain(), t0 = actx.currentTime + i * 0.35;
    o.frequency.value = freq; o.type = "sine"; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.4, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
    o.connect(g); g.connect(actx.destination); o.start(t0); o.stop(t0 + 0.3); } } catch {}
}
export function ring(kind) {
  if (kind === "warn") { beep(1, 880); try { navigator.vibrate && navigator.vibrate(200); } catch {} }
  else { beep(3, 1175); try { navigator.vibrate && navigator.vibrate([300, 150, 300, 150, 300]); } catch {} }
}
let lock = null;
export async function keepAwake(on) {
  try {
    if (on && !lock && navigator.wakeLock) { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); }
    else if (!on && lock) { await lock.release(); lock = null; }
  } catch { lock = null; }
}
