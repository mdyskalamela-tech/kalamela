// MDYS Kalamela – Firestore security rules test. Runs against the Firebase emulator (no real data touched).
// Run:  npm install   then   npm test
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, serverTimestamp, query, where } from "firebase/firestore";

const OWNER = "mdys.kalamela@gmail.com", ED = "2026-27", LIVE = "live-yr", ARCH = "old-yr";
const env = await initializeTestEnvironment({ projectId: "kalamela-rules-test",
  firestore: { rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: 8085 } });

const people = { admin: "admin@x.in", chief: "chief@x.in", tab: "tab@x.in", tab2: "tab2@x.in", stage: "stage@x.in", stage2: "stage2@x.in", sec: "sec@x.in", viewer: "viewer@x.in", norole: "nobody@x.in" };
const role = { admin: "admin", chief: "chief", tab: "tabulator", tab2: "tabulator", stage: "stage", stage2: "stage", sec: "secretary", viewer: "viewer" };
const as = who => who === "anon" ? env.unauthenticatedContext().firestore()
  : who === "unverified" ? env.authenticatedContext("u-unv", { email: people.admin, email_verified: false }).firestore()
  : who === "owner" ? env.authenticatedContext("u-owner", { email: OWNER, email_verified: true }).firestore()
  : env.authenticatedContext("u-" + who, { email: people[who], email_verified: true }).firestore();

async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    for (const [k, r] of Object.entries(role)) await setDoc(doc(db, "users", people[k]), { role: r, ...(k === "stage2" ? { stages: ["s1"] } : {}), ...(k === "sec" ? { centre: "kalyan" } : {}) });
    await setDoc(doc(db, "editions", ED), { name: "2026-27", phase: "setup", config: { a: 1 } });
    await setDoc(doc(db, "editions", LIVE), { name: "live", phase: "live", config: { a: 1 } });
    await setDoc(doc(db, "editions", ARCH), { name: "old", phase: "archived", config: { a: 1 } });
    for (const ed of [ED, LIVE, ARCH]) {
      await setDoc(doc(db, "editions", ed, "centres", "kalyan"), { name: "Kalyan", phone: "999" });
      await setDoc(doc(db, "editions", ed, "participants", "p1"), { name: "A", dob: "2010-01-01", centreId: "kalyan" });
      await setDoc(doc(db, "editions", ed, "centres", "goa"), { name: "Goa" });
      await setDoc(doc(db, "editions", ed, "participants", "p9"), { name: "Z", dob: "2010-01-01", centreId: "goa" });
      await setDoc(doc(db, "editions", ed, "lists", "ev01-g1"), { ev: "Solo" });
      await setDoc(doc(db, "editions", ed, "marks", "ev01-g1__1001"), { att: "Present", j1: [5], j2: [5], ver: false, by: people.tab, rev: 1, enteredBy: people.tab });
      await setDoc(doc(db, "editions", ed, "audit", "a1"), { kind: "x", by: people.tab });
      await setDoc(doc(db, "editions", ed, "locks", "ev09-g1"), { by: people.chief, name: "C" });
    }
    await setDoc(doc(db, "public", ED), { name: "2026-27" });
    await setDoc(doc(db, "public", ED, "chest", "1001"), { events: ["ev01-g1"] });
    await setDoc(doc(db, "public", ED, "status", "ev01-g1"), { status: "pending" });
  });
}
let pass = 0, fail = 0; const failures = [];
async function t(name, allowed, fn) {
  try { await (allowed ? assertSucceeds(fn()) : assertFails(fn())); pass++; }
  catch (e) { fail++; failures.push(`${allowed ? "should ALLOW" : "should DENY"}: ${name} — ${String(e.message || e).split("\n")[0]}`); }
}
const mark = (who, extra = {}) => ({ att: "Present", j1: [8, 7], j2: [7, 7], ver: false, by: people[who], at: serverTimestamp(), rev: 1,
  enteredBy: people[who], enteredAt: serverTimestamp(), enteredName: "N", ...extra });

await seed();
// ---------- public (no sign-in)
await t("anon reads public year", true, () => getDoc(doc(as("anon"), "public", ED)));
await t("anon reads one chest", true, () => getDoc(doc(as("anon"), "public", ED, "chest", "1001")));
await t("anon lists all chests", false, () => getDocs(collection(as("anon"), "public", ED, "chest")));
await t("anon lists public years", false, () => getDocs(collection(as("anon"), "public")));
await t("anon reads stage status", true, () => getDocs(collection(as("anon"), "public", ED, "status")));
await t("anon writes stage status", false, () => setDoc(doc(as("anon"), "public", ED, "status", "ev01-g1"), { status: "done", at: serverTimestamp() }));
await t("anon writes public year", false, () => setDoc(doc(as("anon"), "public", ED), { name: "hack" }));
await t("viewer writes public year", false, () => setDoc(doc(as("viewer"), "public", ED), { name: "hack" }));
await t("admin writes public year", true, () => setDoc(doc(as("admin"), "public", ED), { name: "2026-27" }));
for (const p of ["users/" + people.admin, `editions/${ED}`, `editions/${ED}/participants/p1`, `editions/${ED}/centres/kalyan`, `editions/${ED}/marks/ev01-g1__1001`, `editions/${ED}/audit/a1`, `editions/${ED}/lists/ev01-g1`, "anything/else"])
  await t(`anon reads ${p}`, false, () => getDoc(doc(as("anon"), p)));
await t("unverified email reads year", false, () => getDoc(doc(as("unverified"), "editions", ED)));
await t("signed in, no role, reads year", false, () => getDoc(doc(as("norole"), "editions", ED)));
await t("signed in, no role, reads lists", false, () => getDocs(collection(as("norole"), "editions", ED, "lists")));
// ---------- users
await t("person reads own role", true, () => getDoc(doc(as("tab"), "users", people.tab)));
await t("tabulator reads someone else's role", false, () => getDoc(doc(as("tab"), "users", people.chief)));
await t("tabulator lists team", false, () => getDocs(collection(as("tab"), "users")));
await t("chief makes self admin", false, () => setDoc(doc(as("chief"), "users", people.chief), { role: "admin" }));
await t("no-role person makes self admin", false, () => setDoc(doc(as("norole"), "users", people.norole), { role: "admin" }));
await t("admin adds tabulator", true, () => setDoc(doc(as("admin"), "users", "new@x.in"), { role: "tabulator" }));
await t("admin adds unknown role", false, () => setDoc(doc(as("admin"), "users", "new2@x.in"), { role: "superuser" }));
await t("admin adds mixed-case email", false, () => setDoc(doc(as("admin"), "users", "New@X.in"), { role: "viewer" }));
await t("owner (no user doc) adds admin", true, () => setDoc(doc(as("owner"), "users", "a2@x.in"), { role: "admin" }));
await t("admin lists team", true, () => getDocs(collection(as("admin"), "users")));
// ---------- personal data
for (const w of ["tab", "stage", "viewer"]) {
  await t(`${w} reads participants (DOB/phone/photo)`, false, () => getDocs(collection(as(w), "editions", ED, "participants")));
  await t(`${w} reads Centre forms`, false, () => getDocs(collection(as(w), "editions", ED, "centres")));
  await t(`${w} reads audit log`, false, () => getDocs(collection(as(w), "editions", ED, "audit")));
}
await t("chief reads participants", true, () => getDocs(collection(as("chief"), "editions", ED, "participants")));
// Centre forms → Edit entries: the chief tabulator can correct a Centre's entries and build the lists while the year is being set up
await t("chief writes participants in setup", true, () => setDoc(doc(as("chief"), "editions", ED, "participants", "p3"), { name: "C" }));
await t("chief deletes a participant in setup", true, () => deleteDoc(doc(as("chief"), "editions", ED, "participants", "p3")));
await t("chief writes participants while live", false, () => setDoc(doc(as("chief"), "editions", LIVE, "participants", "p3"), { name: "C" }));
await t("chief writes participants when archived", false, () => setDoc(doc(as("chief"), "editions", ARCH, "participants", "p3"), { name: "C" }));
await t("chief saves a Centre form in setup", true, () => setDoc(doc(as("chief"), "editions", ED, "centres", "goa"), { name: "Goa", entries: [] }));
await t("chief saves a Centre form while live", false, () => setDoc(doc(as("chief"), "editions", LIVE, "centres", "goa"), { name: "Goa" }));
await t("chief removes a whole Centre", false, () => deleteDoc(doc(as("chief"), "editions", ED, "centres", "goa")));
await t("admin removes a whole Centre in setup", true, () => deleteDoc(doc(as("admin"), "editions", ED, "centres", "goa")));
await t("chief builds event lists in setup", true, () => setDoc(doc(as("chief"), "editions", ED, "lists", "ev02-g1"), { ev: "Solo 2" }));
await t("chief builds event lists while live", false, () => setDoc(doc(as("chief"), "editions", LIVE, "lists", "ev02-g1"), { ev: "Solo 2" }));
await t("tabulator writes participants in setup", false, () => setDoc(doc(as("tab"), "editions", ED, "participants", "p4"), { name: "D" }));
await t("tabulator saves a Centre form in setup", false, () => setDoc(doc(as("tab"), "editions", ED, "centres", "x"), { name: "X" }));
await t("tabulator builds event lists in setup", false, () => setDoc(doc(as("tab"), "editions", ED, "lists", "x"), { ev: "X" }));
await t("viewer writes participants in setup", false, () => setDoc(doc(as("viewer"), "editions", ED, "participants", "p4"), { name: "D" }));
await t("chief records when the lists were built", true, () => updateDoc(doc(as("chief"), "editions", ED), { listsBuiltAt: "2026-12-06T10:00:00Z", updatedBy: people.chief, updatedAt: serverTimestamp() }));
await t("chief changes the year's rules", false, () => updateDoc(doc(as("chief"), "editions", ED), { config: { a: 9 } }));
await t("chief changes the year's phase", false, () => updateDoc(doc(as("chief"), "editions", ED), { phase: "live" }));
await t("chief records build time on a live year", false, () => updateDoc(doc(as("chief"), "editions", LIVE), { listsBuiltAt: "x" }));
await t("tabulator records build time", false, () => updateDoc(doc(as("tab"), "editions", ED), { listsBuiltAt: "x" }));
await t("admin writes participants in setup", true, () => setDoc(doc(as("admin"), "editions", ED, "participants", "p2"), { name: "B" }));
await t("admin writes participants while live", false, () => setDoc(doc(as("admin"), "editions", LIVE, "participants", "p2"), { name: "B" }));
await t("admin writes lists while live", false, () => setDoc(doc(as("admin"), "editions", LIVE, "lists", "x"), { ev: "X" }));
// ---------- editions
await t("viewer reads year", true, () => getDoc(doc(as("viewer"), "editions", ED)));
await t("stage reads lists", true, () => getDocs(collection(as("stage"), "editions", ED, "lists")));
await t("chief creates year", false, () => setDoc(doc(as("chief"), "editions", "y2"), { phase: "setup" }));
await t("admin creates year in setup", true, () => setDoc(doc(as("admin"), "editions", "y2"), { phase: "setup" }));
await t("admin creates year already live", false, () => setDoc(doc(as("admin"), "editions", "y3"), { phase: "live" }));
await t("admin takes live year back to setup", false, () => updateDoc(doc(as("admin"), "editions", LIVE), { phase: "setup" }));
await t("admin changes scoring rules while live", false, () => updateDoc(doc(as("admin"), "editions", LIVE), { config: { a: 2 } }));
await t("admin renames live year", true, () => updateDoc(doc(as("admin"), "editions", LIVE), { name: "Live 2" }));
await t("admin reopens archived year", false, () => updateDoc(doc(as("admin"), "editions", ARCH), { phase: "live" }));
await t("owner takes live year back to setup", true, () => updateDoc(doc(as("owner"), "editions", LIVE), { phase: "setup" }));
await seed();
await t("admin deletes year", false, () => deleteDoc(doc(as("admin"), "editions", ED)));
// ---------- marks
const M = id => doc(as(id === "tab2v" ? "tab2" : id), "editions", ED, "marks", "ev02-g1__1002");
await t("viewer reads marks", true, () => getDocs(collection(as("viewer"), "editions", ED, "marks")));
await t("stage manager reads marks", false, () => getDocs(collection(as("stage"), "editions", ED, "marks")));
await t("viewer writes marks", false, () => setDoc(doc(as("viewer"), "editions", ED, "marks", "ev02-g1__1002"), mark("viewer")));
await t("stage writes marks", false, () => setDoc(doc(as("stage"), "editions", ED, "marks", "ev02-g1__1002"), mark("stage")));
await t("tabulator enters marks", true, () => setDoc(M("tab"), mark("tab")));
await t("tabulator stamps someone else as 'by'", false, () => setDoc(doc(as("tab"), "editions", ED, "marks", "ev03-g1__1"), mark("tab", { by: people.tab2 })));
await t("tabulator back-dates 'at'", false, () => setDoc(doc(as("tab"), "editions", ED, "marks", "ev03-g1__2"), mark("tab", { at: new Date(2020, 1, 1) })));
await t("marks with unknown field", false, () => setDoc(doc(as("tab"), "editions", ED, "marks", "ev03-g1__3"), mark("tab", { hack: 1 })));
await t("marks with bad attendance", false, () => setDoc(doc(as("tab"), "editions", ED, "marks", "ev03-g1__4"), mark("tab", { att: "Winner" })));
await t("marks list too long", false, () => setDoc(doc(as("tab"), "editions", ED, "marks", "ev03-g1__5"), mark("tab", { j1: Array(11).fill(1) })));
await t("create marks already verified", false, () => setDoc(doc(as("tab"), "editions", ED, "marks", "ev03-g1__6"), mark("tab", { ver: true, verBy: people.tab, verAt: serverTimestamp() })));
await t("create with rev 5", false, () => setDoc(doc(as("tab"), "editions", ED, "marks", "ev03-g1__7"), mark("tab", { rev: 5 })));
await t("enterer verifies own marks", false, () => updateDoc(M("tab"), { ver: true, verBy: people.tab, verAt: serverTimestamp(), by: people.tab, at: serverTimestamp(), rev: 2 }));
await t("second person verifies", true, () => updateDoc(M("tab2v"), { ver: true, verBy: people.tab2, verAt: serverTimestamp(), by: people.tab2, at: serverTimestamp(), rev: 2 }));
await t("verifier changes a mark while verifying", false, () => updateDoc(M("tab2v"), { j1: [9, 9], ver: true, verBy: people.tab2, verAt: serverTimestamp(), by: people.tab2, at: serverTimestamp(), rev: 3 }));
await t("stale save (wrong revision)", false, () => updateDoc(M("tab"), { ...mark("tab"), rev: 2 }));
await t("re-entry clears verification and takes over 'entered by'", true, () => setDoc(M("tab"), { ...mark("tab"), j1: [6, 6], rev: 3 }));
await t("re-entry keeping old verification", false, () => setDoc(M("tab"), { ...mark("tab"), rev: 4, ver: true, verBy: people.tab2, verAt: serverTimestamp() }));
await t("marks on a locked (announced) event", false, () => setDoc(doc(as("chief"), "editions", ED, "marks", "ev09-g1__1009"), mark("chief")));
await t("marks in an archived year", false, () => setDoc(doc(as("admin"), "editions", ARCH, "marks", "ev02-g1__1"), mark("admin")));
await t("tabulator deletes marks", false, () => deleteDoc(M("tab")));
await t("admin deletes marks while live", false, () => deleteDoc(doc(as("admin"), "editions", LIVE, "marks", "ev01-g1__1001")));
await t("admin clears practice marks in setup", true, () => deleteDoc(doc(as("admin"), "editions", ED, "marks", "ev01-g1__1001")));
// ---------- intake, decisions, locks
await t("tabulator ticks sheets received", true, () => setDoc(doc(as("tab"), "editions", ED, "intake", "ev01-g1"), { rec: true, time: "10:00", by: people.tab }));
await t("intake as someone else", false, () => setDoc(doc(as("tab"), "editions", ED, "intake", "ev01-g1"), { rec: true, by: people.chief }));
await t("stage manager ticks intake", false, () => setDoc(doc(as("stage"), "editions", ED, "intake", "ev01-g1"), { rec: true, by: people.stage }));
await t("tabulator decides a tie", false, () => setDoc(doc(as("tab"), "editions", ED, "decisions", "ev01-g1__1001"), { pos: "1st", by: people.tab }));
await t("chief decides a tie", true, () => setDoc(doc(as("chief"), "editions", ED, "decisions", "ev01-g1__1001"), { pos: "1st", note: "draw", by: people.chief }));
await t("chief decides a tie, recording its score and rank", true, () => setDoc(doc(as("chief"), "editions", ED, "decisions", "ev01-g1__1003"), { pos: "2nd", note: "", score: 78.5, rank: 1, by: people.chief, name: "C" }));
await t("decision with a text score", false, () => setDoc(doc(as("chief"), "editions", ED, "decisions", "ev01-g1__1003"), { pos: "2nd", score: "78", rank: 1, by: people.chief }));
await t("decision with a fractional rank", false, () => setDoc(doc(as("chief"), "editions", ED, "decisions", "ev01-g1__1003"), { pos: "2nd", score: 78, rank: 1.5, by: people.chief }));
await t("decision with an extra field", false, () => setDoc(doc(as("chief"), "editions", ED, "decisions", "ev01-g1__1003"), { pos: "2nd", score: 78, rank: 1, extra: 1, by: people.chief }));
await t("chief decides with a 301-char note", false, () => setDoc(doc(as("chief"), "editions", ED, "decisions", "ev01-g1__1002"), { pos: "1st", note: "x".repeat(301), by: people.chief }));
await t("chief decides on a locked event", false, () => setDoc(doc(as("chief"), "editions", ED, "decisions", "ev09-g1__1009"), { pos: "1st", by: people.chief }));
await t("tabulator announces (locks)", false, () => setDoc(doc(as("tab"), "editions", ED, "locks", "ev01-g1"), { by: people.tab, name: "T", at: serverTimestamp() }));
await t("chief announces (locks)", true, () => setDoc(doc(as("chief"), "editions", ED, "locks", "ev01-g1"), { by: people.chief, name: "C", at: serverTimestamp() }));
await t("chief edits a lock", false, () => updateDoc(doc(as("chief"), "editions", ED, "locks", "ev01-g1"), { name: "X" }));
await t("tabulator unlocks", false, () => deleteDoc(doc(as("tab"), "editions", ED, "locks", "ev01-g1")));
await t("chief unlocks", true, () => deleteDoc(doc(as("chief"), "editions", ED, "locks", "ev01-g1")));
// ---------- schedule, stage
const plan = who => ({ stages: [{ id: "s1", name: "Stage 1" }], items: {}, auto: { stages: 3 }, by: people[who], at: serverTimestamp() });
await t("admin saves schedule", true, () => setDoc(doc(as("admin"), "editions", ED, "plan", "main"), plan("admin")));
await t("chief saves schedule", false, () => setDoc(doc(as("chief"), "editions", ED, "plan", "main"), plan("chief")));
await t("schedule with extra field", false, () => setDoc(doc(as("admin"), "editions", ED, "plan", "main"), { ...plan("admin"), x: 1 }));
await t("schedule under another id", false, () => setDoc(doc(as("admin"), "editions", ED, "plan", "other"), plan("admin")));
await t("schedule with 41 stages", false, () => setDoc(doc(as("admin"), "editions", ED, "plan", "main"), { ...plan("admin"), stages: Array(41).fill({}) }));
await t("viewer reads schedule", true, () => getDoc(doc(as("viewer"), "editions", ED, "plan", "main")));
await t("stage manager starts an event", true, () => setDoc(doc(as("stage"), "public", ED, "status", "ev01-g1"), { status: "active", at: serverTimestamp() }));
await t("viewer starts an event", false, () => setDoc(doc(as("viewer"), "public", ED, "status", "ev01-g1"), { status: "active", at: serverTimestamp() }));
await t("stage status with bad value", false, () => setDoc(doc(as("stage"), "public", ED, "status", "ev01-g1"), { status: "hacked", at: serverTimestamp() }));
await t("stage manager marks attendance", true, () => setDoc(doc(as("stage"), "editions", ED, "att", "ev01-g1__1001"), { att: "Present", by: people.stage, name: "S", at: serverTimestamp() }));
await t("attendance as someone else", false, () => setDoc(doc(as("stage"), "editions", ED, "att", "ev01-g1__1001"), { att: "Present", by: people.tab, name: "S", at: serverTimestamp() }));
await t("viewer marks attendance", false, () => setDoc(doc(as("viewer"), "editions", ED, "att", "ev01-g1__1001"), { att: "Absent", by: people.viewer, name: "V", at: serverTimestamp() }));
// stage managers limited to some stages (Team & roles): stage2 runs only Stage 1 (s1)
await t("admin saves a schedule with events on stages", true, () => setDoc(doc(as("admin"), "editions", ED, "plan", "main"), { ...plan("admin"), stages: [{ id: "s1", name: "Stage 1" }, { id: "s2", name: "Stage 2" }], items: { "ev01-g1": { stage: "s1", order: 1 }, "ev02-g1": { stage: "s2", order: 1 } } }));
await t("limited stage manager starts an event on their stage", true, () => setDoc(doc(as("stage2"), "public", ED, "status", "ev01-g1"), { status: "active", at: serverTimestamp() }));
await t("limited stage manager starts an event on another stage", false, () => setDoc(doc(as("stage2"), "public", ED, "status", "ev02-g1"), { status: "active", at: serverTimestamp() }));
await t("limited stage manager starts an unscheduled event", false, () => setDoc(doc(as("stage2"), "public", ED, "status", "ev07-g1"), { status: "active", at: serverTimestamp() }));
await t("limited stage manager marks attendance on their stage", true, () => setDoc(doc(as("stage2"), "editions", ED, "att", "ev01-g1__1002"), { att: "Absent", by: people.stage2, name: "S2", at: serverTimestamp() }));
await t("limited stage manager marks attendance on another stage", false, () => setDoc(doc(as("stage2"), "editions", ED, "att", "ev02-g1__1003"), { att: "Absent", by: people.stage2, name: "S2", at: serverTimestamp() }));
await t("limited stage manager clears attendance on another stage", false, () => deleteDoc(doc(as("stage2"), "editions", ED, "att", "ev02-g1__1003")));
await t("stage manager with no stages ticked runs any stage", true, () => setDoc(doc(as("stage"), "public", ED, "status", "ev02-g1"), { status: "active", at: serverTimestamp() }));
await t("tabulator runs any stage", true, () => setDoc(doc(as("tab"), "editions", ED, "att", "ev02-g1__1003"), { att: "Present", by: people.tab, name: "T", at: serverTimestamp() }));
await t("admin gives a stage manager stages", true, () => setDoc(doc(as("admin"), "users", "new@x.in"), { role: "stage", name: "N", stages: ["s1", "s2"] }));
await t("stages that are not a list", false, () => setDoc(doc(as("admin"), "users", "new@x.in"), { role: "stage", stages: "s1" }));
await t("stage manager gives themselves stages", false, () => setDoc(doc(as("stage2"), "users", people.stage2), { role: "stage", stages: [] }));
// Centre secretaries: only their own Centre; changes as requests (setup only) that an admin decides; published results
const req = (by = people.sec, extra = {}) => ({ centreId: "kalyan", centre: "Kalyan", status: "pending", proposal: { people: [] }, note: "", by, name: "S", at: serverTimestamp(), ...extra });
await t("secretary reads the year (rules, phase)", true, () => getDoc(doc(as("sec"), "editions", ED)));
await t("secretary reads their Centre's form", true, () => getDoc(doc(as("sec"), "editions", ED, "centres", "kalyan")));
await t("secretary reads another Centre's form", false, () => getDoc(doc(as("sec"), "editions", ED, "centres", "goa")));
await t("secretary lists their Centre's participants", true, () => getDocs(query(collection(as("sec"), "editions", ED, "participants"), where("centreId", "==", "kalyan"))));
await t("secretary lists all participants", false, () => getDocs(collection(as("sec"), "editions", ED, "participants")));
await t("secretary reads another Centre's participant", false, () => getDoc(doc(as("sec"), "editions", ED, "participants", "p9")));
await t("secretary writes their Centre's form directly", false, () => setDoc(doc(as("sec"), "editions", ED, "centres", "kalyan"), { name: "Kalyan", entries: [] }));
await t("secretary writes a participant directly", false, () => setDoc(doc(as("sec"), "editions", ED, "participants", "p1"), { name: "B", centreId: "kalyan" }));
await t("secretary reads marks", false, () => getDoc(doc(as("sec"), "editions", ED, "marks", "ev01-g1__1001")));
await t("secretary reads event lists", false, () => getDoc(doc(as("sec"), "editions", ED, "lists", "ev01-g1")));
await t("secretary sends changes for approval (setup)", true, () => setDoc(doc(as("sec"), "editions", ED, "requests", "kalyan"), req()));
await t("secretary marks their own request approved", false, () => setDoc(doc(as("sec"), "editions", ED, "requests", "kalyan"), req(people.sec, { status: "approved" })));
await t("secretary sends changes for another Centre", false, () => setDoc(doc(as("sec"), "editions", ED, "requests", "goa"), req(people.sec, { centreId: "goa" })));
await t("secretary sends changes in someone else's name", false, () => setDoc(doc(as("sec"), "editions", ED, "requests", "kalyan"), req(people.admin)));
await t("secretary sends changes once the year is live", false, () => setDoc(doc(as("sec"), "editions", LIVE, "requests", "kalyan"), req()));
await t("chief reads a request", true, () => getDoc(doc(as("chief"), "editions", ED, "requests", "kalyan")));
await t("chief approves a request", false, () => updateDoc(doc(as("chief"), "editions", ED, "requests", "kalyan"), { status: "approved", decidedBy: people.chief, decidedAt: serverTimestamp() }));
await t("admin rejects a request with a reply", true, () => updateDoc(doc(as("admin"), "editions", ED, "requests", "kalyan"), { status: "rejected", reply: "Use the card spelling", decidedBy: people.admin, decidedAt: serverTimestamp() }));
await t("admin changes the proposal while deciding", false, () => updateDoc(doc(as("admin"), "editions", ED, "requests", "kalyan"), { status: "approved", proposal: {} }));
await t("secretary withdraws a decided request", false, () => deleteDoc(doc(as("sec"), "editions", ED, "requests", "kalyan")));
await t("secretary sends again after a rejection", true, () => setDoc(doc(as("sec"), "editions", ED, "requests", "kalyan"), req()));
await t("secretary withdraws a pending request", true, () => deleteDoc(doc(as("sec"), "editions", ED, "requests", "kalyan")));
await t("admin publishes a Centre's results", true, () => setDoc(doc(as("admin"), "editions", ED, "centreResults", "kalyan"), { centre: "Kalyan", rows: [] }));
await t("chief publishes a Centre's results", false, () => setDoc(doc(as("chief"), "editions", ED, "centreResults", "goa"), { centre: "Goa", rows: [] }));
await t("secretary reads their Centre's results", true, () => getDoc(doc(as("sec"), "editions", ED, "centreResults", "kalyan")));
await t("secretary reads another Centre's results", false, () => getDoc(doc(as("sec"), "editions", ED, "centreResults", "goa")));
await t("admin adds a Centre secretary with a Centre", true, () => setDoc(doc(as("admin"), "users", "newsec@x.in"), { role: "secretary", name: "N", centre: "goa" }));
await t("secretary changes their own Centre", false, () => setDoc(doc(as("sec"), "users", people.sec), { role: "secretary", centre: "goa" }));
// team chest numbers (one per Sakha, drawn by lot): chief/admin while setting up
await t("chief saves team numbers in setup", true, () => setDoc(doc(as("chief"), "editions", ED, "teamNos", "main"), { nos: { "Kalyan|st thomas": { no: 3, centre: "Kalyan", sakha: "St Thomas" } }, by: people.chief, at: serverTimestamp() }));
await t("chief saves team numbers while live", false, () => setDoc(doc(as("chief"), "editions", LIVE, "teamNos", "main"), { nos: {}, by: people.chief, at: serverTimestamp() }));
await t("tabulator saves team numbers", false, () => setDoc(doc(as("tab"), "editions", ED, "teamNos", "main"), { nos: {}, by: people.tab, at: serverTimestamp() }));
await t("team numbers in someone else's name", false, () => setDoc(doc(as("chief"), "editions", ED, "teamNos", "main"), { nos: {}, by: people.admin, at: serverTimestamp() }));
await t("team numbers in another document", false, () => setDoc(doc(as("chief"), "editions", ED, "teamNos", "other"), { nos: {}, by: people.chief, at: serverTimestamp() }));
await t("secretary reads team numbers", false, () => getDoc(doc(as("sec"), "editions", ED, "teamNos", "main")));
await t("viewer reads attendance", false, () => getDocs(collection(as("viewer"), "editions", ED, "att")));
// ---------- certificate designs
const certs = who => ({ templates: { d1: { name: "Design", src: "templates/x.pdf", pages: { "1st": 0 }, boxes: [] } }, assign: { default: "d1" }, by: people[who], at: serverTimestamp() });
await t("viewer reads certificate designs", true, () => getDoc(doc(as("viewer"), "editions", ED, "certs", "main")));
await t("anon reads certificate designs", false, () => getDoc(doc(as("anon"), "editions", ED, "certs", "main")));
await t("admin saves certificate designs", true, () => setDoc(doc(as("admin"), "editions", ED, "certs", "main"), certs("admin")));
await t("admin saves certificate designs while live", true, () => setDoc(doc(as("admin"), "editions", LIVE, "certs", "main"), certs("admin")));
await t("admin saves certificate designs when archived", false, () => setDoc(doc(as("admin"), "editions", ARCH, "certs", "main"), certs("admin")));
await t("chief saves certificate designs", false, () => setDoc(doc(as("chief"), "editions", ED, "certs", "main"), certs("chief")));
await t("certificate designs under another id", false, () => setDoc(doc(as("admin"), "editions", ED, "certs", "other"), certs("admin")));
await t("certificate designs with extra field", false, () => setDoc(doc(as("admin"), "editions", ED, "certs", "main"), { ...certs("admin"), x: 1 }));
await t("certificate designs with no designs", false, () => setDoc(doc(as("admin"), "editions", ED, "certs", "main"), { ...certs("admin"), templates: {} }));
await t("certificate designs signed as someone else", false, () => setDoc(doc(as("admin"), "editions", ED, "certs", "main"), { ...certs("admin"), by: people.chief }));
// ---------- audit, payments
await t("stage manager writes audit entry", true, () => setDoc(doc(as("stage"), "editions", ED, "audit", "a2"), { kind: "stage", by: people.stage, at: serverTimestamp() }));
await t("audit entry as someone else", false, () => setDoc(doc(as("tab"), "editions", ED, "audit", "a3"), { kind: "x", by: people.chief, at: serverTimestamp() }));
await t("owner edits audit", false, () => updateDoc(doc(as("owner"), "editions", ED, "audit", "a1"), { kind: "y" }));
await t("owner deletes audit", false, () => deleteDoc(doc(as("owner"), "editions", ED, "audit", "a1")));
await t("chief reads audit", true, () => getDocs(collection(as("chief"), "editions", ED, "audit")));
await t("admin records payment", true, () => setDoc(doc(as("admin"), "editions", ED, "payments", "kalyan"), { amount: 15200, by: people.admin }));
await t("payment amount as text", false, () => setDoc(doc(as("admin"), "editions", ED, "payments", "kalyan"), { amount: "15200", by: people.admin }));
await t("chief records payment", false, () => setDoc(doc(as("chief"), "editions", ED, "payments", "kalyan"), { amount: 1, by: people.chief }));
await t("tabulator reads payments", false, () => getDocs(collection(as("tab"), "editions", ED, "payments")));

console.log(failures.join("\n"));
console.log(`\n${pass} passed, ${fail} failed`);
await env.cleanup(); process.exit(fail ? 1 : 0);
