# MDYS Kalamela website – admin guide

This website runs the Mumbai Diocese Kalamela every year: it reads the Centre entry forms, gives chest numbers, prints event lists and admit cards, runs the tabulation room, and produces results, the championship table, certificate lists and the Kendra list.

It belongs to the Diocese. Everything runs on the **Diocese Google account**: the database and sign-in are in Google Firebase, and the web pages are on GitHub Pages. Both are free at our size. Nobody needs to install anything or write code to use it or to run it next year.

**Who should read what**
- Setting it up for the first time: Part A (once, about 1–2 hours).
- Running a Kalamela year: Part B.
- On the day: Part C.
- When something goes wrong: Part D.

---

## Part A – first-time setup

Do all of this signed in to the **Diocese Google account** in Chrome.

### A1. Create the Firebase project
1. Go to **console.firebase.google.com** and click **Create a project**.
2. Name it `mdys-kalamela` (any name works). Turn **Google Analytics off**. Click **Create project**.

### A2. Turn on Google sign-in
1. In the left menu: **Build → Authentication → Get started**.
2. Under **Sign-in method**, choose **Google**, switch it **on**, pick the Diocese email as the support email, and **Save**.

### A3. Create the database
1. Left menu: **Build → Firestore Database → Create database**.
2. Location: **asia-south1 (Mumbai)**. This cannot be changed later.
3. Choose **Start in production mode** and click **Create**.

### A4. Connect the website to Firebase
1. Click the **gear icon → Project settings**. Under **Your apps**, click the **</>** (Web) icon.
2. Nickname: `Kalamela website`. Don't tick Firebase Hosting. Click **Register app**.
3. You'll see a block called `firebaseConfig` with `apiKey`, `authDomain` and so on. Keep this page open.
4. Open the file **js/config.js** from this folder in Notepad and:
   - replace `OWNER_EMAIL` with the Diocese email, **all lowercase**, e.g. `"mdys.kalamela@gmail.com"`;
   - replace each `PASTE-HERE` value with the matching value from Firebase.
5. Save the file.

These Firebase values are not passwords. Anyone could see them in the website; the security comes from the rules in the next step.

### A5. Publish the security rules
1. Open **firestore.rules** in Notepad. Replace `OWNER_EMAIL` with the same Diocese email, **all lowercase**. Save.
2. In Firebase: **Firestore Database → Rules** tab. Select everything in the box, delete it, and paste the whole contents of `firestore.rules`. Click **Publish**.

### A6. Put the website on GitHub Pages
1. Go to **github.com** and **Sign up** with the Diocese email. Choose a username, e.g. `mdys-kalamela`.
2. Click **+ → New repository**. Name: `kalamela`. Choose **Public** (needed for free GitHub Pages; there are no secrets in the files). Click **Create repository**.
3. Click **uploading an existing file**. Drag in **everything in this folder except the `test` folder**: `index.html`, `me.html`, `firestore.rules`, `storage.rules`, `storage-cors.json`, the guides, and the folders `css`, `js`, `vendor`, `templates`, `fonts`, `img`, `tools`. Click **Commit changes**.
4. Go to the repository's **Settings → Pages**. Under **Build and deployment**, Source: **Deploy from a branch**; Branch: **main**, folder **/ (root)**. Click **Save**.
5. After a minute or two the address appears at the top of that page, e.g. `https://mdys-kalamela.github.io/kalamela/`. This is the Kalamela website. Bookmark it.

### A7. Allow sign-in from that address
1. Firebase: **Authentication → Settings → Authorized domains → Add domain**.
2. Add the GitHub address without `https://` and without the path, e.g. `mdys-kalamela.github.io`. Click **Add**.

### A8. First sign-in
1. Open the website and **Sign in with Google** using the Diocese account. It is always an admin.
2. You'll see **Years**. Create `2026-27` (copy rules from "Built-in defaults").
3. Open **Team & roles** and add the people who will help (see Part B, step 1).

Setup is done.

---

## Part B – running a Kalamela year

### Finding your way
The menu has four areas, with the screens of the current area underneath:
- **Entries**: Centre forms, Participants & admit cards, Event lists (before the day)
- **Tabulation**: Control, Stage, Marks entry, Results & ties (on the day)
- **Results**: Result slip, All results, Scoreboard, Prathibha & Thilakam, Certificates, Kendra list
- **Settings**: Rules, Schedule, Years, Team & roles, Backup & audit

Each person sees only the areas their role allows. Admins start in Entries while the year is being set up; on the day, tabulators start in Tabulation. Stage managers see only their Stage screen, and only the stages ticked for them under Team & roles. Viewers see Results only.

### Roles
| Role | Can do |
|---|---|
| **Admin** | Everything: years, rules, Centre forms, team list, clearing practice data |
| **Chief tabulator** | Tabulation, committee tie decisions, correcting Centres' entries and building the event lists (while setting up), participant list and admit cards, backups |
| | *Only admins and the chief tabulator can see personal details (dates of birth, phone numbers, photos).* |
| **Tabulator** | Intake ticks, marks entry, verification |
| **Stage manager** | Their stage's running order (Start / Mark completed) and Present / Absent for each entry. Cannot see marks or personal details. Under **Team & roles → Stages**, tick the stages each stage manager runs: they see and change only those (start / completed, Present / Absent); none ticked = every stage. Set up the stages under **Schedule** first. |
| **Viewer** | Results and scoreboard only |
| **Centre secretary** | Only their own Centre (choose it under Team & roles → Stages / Centre): checks its participants, entries and teams, and sends corrections, which an admin approves or rejects; nothing can be sent once the year is Live. Sees their Centre's results only after you publish them. Never sees marks, event lists or other Centres |

People sign in with their own Google (Gmail) account. Add the exact Gmail address under **Team & roles**. Remove people after the Kalamela.

### Year phases
- **Setting up**: Centre forms can be imported or corrected on the website, and event lists rebuilt; practice marks can be cleared.
- **Live**: the day itself. Entries are locked. Marks can be entered but can never be bulk-deleted. Only the Diocese account can switch a live year back to Setting up, and the scoring rules are locked.
- **Archived**: read-only for everyone. Only the Diocese account can reopen it.

### Yearly checklist

**1. When the Kalamela notice is prepared (Aug–Sep)**
- **Years → Start a new year**, copying the rules from last year.
- **Rules**: check the date, venue, age groups (birth-date cut-offs move by one year every year), fees, points, events and judging criteria against the latest Kalamela Manual. Save.
- **Team & roles**: add this year's admins, chief tabulator and tabulation team.
- **The Centre form**: the website reads two kinds of form.
  - The **Centre registration form** (the one sent to Centres in 2026–27, based on last year's form): sheets "Individuals Group I", "Individuals Group II", one sheet per team ("Group Song Team 1", "Mime 2"…) and "Declaration". The "Individuals …" sheet names must match the age-group names on the Rules screen. Event names are matched loosely (e.g. "Solo Malayalam Female" = "Solo Malayalam (Female)").
  - The website's own entry form in `templates/`.
  - If the Manual adds or renames events, update the form's event names too.

**2. Entries (Oct–Nov)**
- Send the Centre entry form to every Centre with the notice.
- As forms arrive: **Centre forms → Upload**. Read the issues listed for each Centre, ask the Centre to fix and resend, and upload again; the new upload replaces the old one.
  - The registration form has **no gender column**, so a missing gender is **not** listed as an issue on upload. Gender is added by hand under **Entries → Participants** (see step 3) or in the editors. The site still fills it in where the form shows it: solo songs (Male/Female), Margamkali (girls), or **(M)**/**(F)** after a name. Kalaprathibha / Kalathilakam need everyone's gender before results.
  - Fees: the website counts the Shakha Vihitham from **"Total number of Shakhas"** on the form's Declaration, even where the form itself shows Rs. 0 for it.
  - Photos: a photo belongs to the row its top-left corner is on; one nudged a little below its row goes to the next person only if that person has no photo yet. Forms saved by Google Sheets, phone apps or other spreadsheet programs often record row heights smaller than the photos; the website allows for that. If two photos land on one row, or a photo is in a format it can't show (not JPG/PNG), the issues list says so.
  - **Same photo, two names**: if one photo appears next to two different spellings or dates of birth (e.g. "Allen Thomas" and "Allen Mathew Thomas"), the issues list says so. That is usually one person who would otherwise get two chest numbers: correct it with **Edit entries** (remove the duplicate person and put their entries on the right one) or ask the Centre to fix the form. Capitals, dots and "(sub)" after a name are ignored, so "RYAN C REJI" and "Ryan C. Reji" with the same date of birth are already one person.
- **Correcting a Centre without a new Excel file**: **Centre forms → Edit entries** next to the Centre (admins and the chief tabulator, while the year is *Setting up*). You can:
  - correct a person's name, gender, date of birth, Sakha, membership no., WhatsApp no. or photo; add or remove a person
  - add, change or remove individual entries (event, place at Centre, who)
  - change a team's event, place, Sakha or song, and add, remove or swap members and substitutes
  - correct the Centre's Sakhas, Shakha count (for the fee) and food numbers

  The screen checks everything with the same rules as an upload as you type. Problems in red must be fixed before saving (an entry with nobody chosen, the same person twice); the others are warnings that are kept in the Centre's issues list. **Save changes** works like uploading that Centre's form again: **chest numbers and photos stay**, also when a name or date of birth is corrected. A person whose corrected date of birth moves them to the other age group gets a new chest number in that group's range at the next build. Unsaved changes stay if you open another screen and come back.
  - **Edit by event** (button on **Centres received**) does the same one event at a time, like the event-wise registration list: pick an event and group (or use ‹ ›), and you see every Centre's entries with chest numbers. Change a place, a name or a gender, remove an entry, or **Add an entry** (choose the Centre, then the person, or **+ New person…** with name, date of birth, gender and Sakha). For team events, change members and roles, add or remove a team. Changes across several events and Centres are kept until you press **Save changes**, which saves each changed Centre. If someone else changed one of those Centres in the meantime, that save is refused rather than overwriting their work: close the screen and open it again.
  - **Upload keeps names and Sakhas exactly as the Centre wrote them.** One exception: the same name written with other capitals or dots and the same date of birth ("RYAN C REJI" / "Ryan C. Reji") is always one person, because the website gives them the same record.
  - **Tidy up** (the panel at the top of each Centre's **Edit entries**) suggests, and you decide; nothing changes until you press **Save changes**:
    1. **Possible duplicate people** – the same person written two ways (same photo; same name with another date of birth; or a similar name such as "Allen Thomas" / "Allen Mathew Thomas" with the same, or day-and-month-swapped, date of birth). Choose the record to keep (usually the one with the chest number), tick the ones that are the same person and press **Merge**: their individual events and team places move to the kept record (if both were in the same event, the kept record's entry stays and the other is dropped), and details it lacks are copied over. Twins can look alike here, so compare the photos and press **Not the same person** when they differ.
    2. **Sakha (parish) names** – every Sakha name used in the Centre, with how many participants and teams use it. Type the full, correct name under **Correct name** (for short names such as "BMTC" or "Ebenezer"), or press a suggestion to fill it in: another spelling of the same Sakha, the full name on the Centre's Sakha list that a short name stands for, or tidy capitals. Giving two names the same correct name merges them. **Apply Sakha names** changes participants, teams and the Centre's Sakha list.
    3. **Clean participants' details** – names in ALL CAPITALS or small letters become "Anna Mathew"; WhatsApp numbers lose spaces, dashes, +91 or a leading 0. Untick any to keep as written. Every other detail can be corrected in the People table.

    After saving, build the event lists again. Uploading a Centre's form again brings back its old spellings and duplicates, so tidy after the last upload.
  - After saving, the Centre shows **edited** and the build box says which Centres changed since the last build. **Build the event lists again** so the lists, chest numbers and admit cards include the changes, and reprint any admit card that changed.
  - A Centre corrected here and then **uploaded again** from Excel is replaced by the upload, so make later corrections in one place.
  - Uploading forms, removing a whole Centre and recording fees stay with admins.
- **Centre secretaries**: add each Centre's secretary under **Team & roles** with the role **Centre secretary** and choose their Centre. They sign in and see **My Centre's entries**: their participants, events and teams, and the issues found in their form. To correct something they open the entries (the same editor, including Tidy up) and press **Send for approval**, with a note.
  - Their changes wait under **Centre forms** ("N Centre secretaries have sent changes for approval", and **changes to approve** next to the Centre). Press **Review**: you see exactly what changes compared with what is saved (participants, individual entries, teams, Centre details) and the secretary's note.
  - **Approve and save** saves the changes like an upload of that Centre (chest numbers and photos stay). **Edit before approving** opens the request in the editor so you can adjust it first; saving approves it. **Reject** needs a reason, which the secretary sees; they can correct and send again. Then build the event lists again.
  - Requests can be sent only while the year is **Setting up**. Once it is **Live**, secretaries can only view their entries.
  - **Results**: after the Kalamela, **Results & ties → Results for Centre secretaries → Publish**. Each secretary then sees only their own Centre's announced results (places, points, scores, Centre points and position, and any Kalaprathibha / Kalathilakam). Publish again after more results are announced; **Unpublish** hides them again.
- **Fees**: the **Due** column is registration fees + food, worked out from what is saved: individual entries × Rs. 100, teams × Rs. 200, Shakhas × Rs. 750 (Shakha Vihitham) and food headcount × Rs. 260 (rates from **Rules**). Dinner is charged as intimated and is not included. Click an amount to see the working. **≠ form** means the Centre's own form shows a different total: usually because the Centre was edited on the website (entries removed or duplicates merged) or an entry couldn't be read (see Issues). If the Declaration has no number of Shakhas, the Sakha names used in the form are counted instead.
- Record fees received in the **Paid** column; **Balance** shows what is still due.

**3. After the entry deadline**
- **Centre forms → Team chest numbers (drawn by lot)** (admins or the chief tabulator), before building the lists. Team events use one chest number per **Sakha (church)**, drawn by lot: once a Sakha gets a number, all its team entries (Group Song, Mime, Margam Kali…) use that same number. The card lists every Sakha that has a team.
  - Fix Sakha names first (**Edit entries → Tidy up → Sakha names**): a Sakha written two ways ("St. Thomas" and "St Thomas MTC") counts as two Sakhas and would get two numbers.
  - **Draw lots for Sakhas without a number** gives each a random free number from 1 up to the number of Sakhas. If you drew lots in the hall instead, type the numbers in. **Draw all again** throws away every number and draws afresh (it asks first).
  - **Save team numbers**. Numbers must be 1–999 and different for each Sakha. They stay the same when you build again; a Sakha added later gets a number by drawing lots again (the others keep theirs).
  - A team with no Sakha in its form can't get a number and is left out of the event lists until you add its Sakha in **Edit entries**. The card and the build say which teams.
  - Numbers can be changed only while setting up, not once the year is live.
- **Centre forms → Build event lists and chest numbers** (admins or the chief tabulator). Chest numbers start at 1001 (Group I) and 2001 (Group II). Building again later keeps the numbers already given.
- **Entries → Participants & admit cards**: if a yellow box says some participants have no gender, click **Show only these** and choose Male or Female for each (admins and the chief tabulator, while the year is being set up). It is saved at once and used in the results; no rebuild needed. A gender set here is kept if the Centre's form is uploaded again.
- **Entries → Participants & admit cards → Download admit cards (PDF).** You get 8 cards per A4 page, ready to print and cut. Each card has the Kalamela name, date and venue, the photo, chest number, group and events, but no name, Sakha or Centre. To print one Centre's cards, type the Centre's name in the search box first, then download. Print **Event lists** for stage managers.
- **Lists for Centre secretaries** (Participants & admit cards → **Lists for Centre secretaries**): choose one Centre or **All Centres**, then **Download PDF** or **Download Excel**. Each Centre gets its own page (PDF) or sheet (Excel): every participant with chest number, group, Sakha, individual events and team events (with the Sakha's team chest number, "– sub" for substitutes), then the Centre's team entries with team number and members. Make it after building the lists and drawing the team chest numbers; if a number is still missing the list shows "—" and the screen says so.
- **Lists for stage managers** (Event lists → **Lists for stage managers**): every event with its entries sorted by chest number (chest number, name, Sakha, Centre; team number and members for team events) and a Present box to tick. Once the schedule is planned, events are grouped by stage in running order with planned times, and each stage starts on a new page; choose one stage to print just that stage's list. **All events in one sheet (.xlsx)** gives the same in one Excel sheet, sorted by stage and event.
- **Settings → Schedule → Auto-plan**: set the options and press **Auto-plan the schedule**. It fills in the stages and rooms, the running order and the planned times from the event lists. Nobody is put in two events at the same time (team members included).
  - **Stages available**: the most stages you can run at once. **Rooms**: halls for written and drawing events (0 = run them on the stages).
  - **Day starts**, **Lunch at**, **Lunch break**: nothing is planned across lunch.
  - **Minutes between events on a stage** (clearing the stage) and **Minimum minutes between a participant's events** (time to change and move).
  - **Event order and timing**: each event is **First**, **Middle** or **Last**. Every stage runs its First events, then Middle, then Last. The defaults: Group Song First, individual events Middle, Margamkali, Choreography, Tableau and Mime Last. Also set Stage or Room, and the minutes (per entry on a stage; for the whole event in a room).
  - **Judging panels** (table in the Auto-plan box): one row per kind of panel. Defaults: *Music – vocal* (solos, Group Song), *Music – instrumental*, *Speech* (elocution, Bible reading, recitation), *Quiz*, *Dance* (Margamkali, Choreography), *Drama* (Tableau, Mime).
    - **How many panels**: if you have 2 Speech panels, set 2. Their events are shared between *Speech 1* and *Speech 2* and can run side by side. A panel never judges two events at once.
    - **Judges in each panel**: used to count the judges you need (shown at the top of the table and in the result). Marks entry follows the **Rules** screen (1 or 2 judges per event); a warning shows if the two don't match.
    - **+ Add panel**, rename a panel by typing over its name (its events follow), or **Remove** it (its events become "marked later").
    - Choose each event's panel in **Event order, timing and judges** (the Judging panel column). Written and drawing events are "marked later" (no live judges).
    - **Keep each judging panel on one stage** (ticked): judges don't have to move between stages. It costs only a few minutes.
    - The result shows which panel judges each event (e.g. "Judges: Speech 2" under the event) and how long each panel is busy. Judges usually set the length of the day more than stages do: if the result says a panel "sets the pace", one more panel of that kind helps more than another stage.
  - Two tick boxes: Middle events wait until every First event has finished; Last events wait until every individual event has finished. Unticking the second one lets team events start earlier, which shortens the day.
  - The result shows the estimated finish time for each stage and room and warns if the day runs late. If it does, add a stage, untick the second box, or lower the minutes.
  - Check the plan, move events with ↑ ↓ or change times if needed, then click **Save and publish**. The Auto-plan settings are saved with the schedule and come back next year.
- You can still plan by hand: add the stages and rooms, put each event on one using **Put on**, order them with ↑ ↓, set the stage's **First start** and press **Fill times**. Click **Save and publish**.
  - **Each event has its own Minutes** in the stage's list, e.g. Bible Reading 6, Elocution 6, Recitation 8 per entry, so events sharing a stage get their own length. Written and drawing events show minutes for the **whole event**, since everyone writes at once. These are the same minutes as in Auto-plan's event table, and Group I and Group II of an event share them.
  - **Fill times** plans each event after the previous one: its minutes × entries, plus the **Minutes between events on a stage**, and moves an event to after lunch rather than running across it. **Ends about** shows when each event should finish.
  - After Fill times, changing an event's minutes or moving it with ↑ ↓ updates the times by itself. Typing a start time by hand switches that off for the stage until you press Fill times again. This also updates the participants' **My Kalamela** page. You can change it again any time, including on the day.
- Add stage managers under **Team & roles** with the role **Stage manager**.
- Hold a **practice run** with the tabulation team and stage managers on the venue Wi-Fi, using a few made-up marks.
- **Backup & audit → Clear practice marks.**

**4. Morning of the Kalamela**
- **Years → Go live.**

**5. After the Kalamela**
- **Backup & audit → Download full backup** and **Download Excel backup**. Save both in the Diocese Google Drive.
- Print or download the **Kendra list**. Make any certificates not printed on the day (below).
- **Years → Archive.**
- Remove temporary helpers from **Team & roles**.

**Certificate designs (Settings → Certificate designs, admins)**
- **One-time update first:** publish the current `firestore.rules` (Part A, step A5). Until then, saving designs says "the database rules need the update", and certificates use the built-in Diocese design.
- **Built-in design:** until you save your own, certificates use the Diocese 2026 Canva design (`templates/Diocese_Kalamela_Certificate_2026.pdf`):
  - **Group I → "Below 18"**
  - **Group II → "Above 18"**
  - **Team events → the design without a category**

  Each has 1st, 2nd and 3rd place pages.
- **Add a design:**
  1. Make it in Canva (or any tool) with blank spaces for the details. Download it as **PDF**.
  2. Upload the PDF to the **`templates` folder** on GitHub (Add file → Upload files).
  3. In **Certificate designs → Add a design**, give it a name and type (or pick) the file name.
- **Place the text:** in the editor, **drag** each box onto its blank space and drag a box's **right edge** to change its width. Arrow keys move the selected box. Each box has:
  - **Text:** made of the fields `{name}`, `{centre}`, `{event}`, `{place}`, `{group}`, `{sakha}` and `{year}`, plus any words you like, for example `{event} ({group})`.
  - **Font, size and colour.**
  - **Smallest size:** long text shrinks down to this size to fit the box.
- **Pages:** choose which page of the PDF is used for 1st, 2nd and 3rd place. A single page for all places is fine; add a `{place}` box if the design doesn't print the place.
- **Check it:** **Preview PDF** shows exactly how a certificate prints, with sample details.
- **Which design each event uses:** set a **default**, optionally one per **group**, and optionally one for **single events**. An event uses its own choice, else its group's, else the default.
- Click **Save designs**. Designs are saved per year and can be changed on the day; an archived year is read-only.
- **Uploading designs from the website instead of GitHub (optional):** this needs Firebase's paid **Blaze** plan. This much use stays within the free allowance, but a billing card is required. Then:
  1. In Firebase, **Upgrade** to Blaze, and open **Storage → Get started**.
  2. **Storage → Rules:** paste `storage.rules` and **Publish**. Allow it to read Firestore when asked.
  3. Allow the website to download the files. Run this once in Google Cloud Shell, after uploading `storage-cors.json`:
     `gsutil cors set storage-cors.json gs://mdys-kalamela.firebasestorage.app`
  4. In `js/config.js` add the line `export const CERT_UPLOADS = true;` and upload it.

  Certificate designs then shows **or upload a PDF**.

**Certificates (on the day, as results are announced)**
- **Results → Certificates → Print certificates** writes each winner's details onto the designs above and gives one PDF to print. The screen names the designs in use.
- One certificate per individual winner and **one per team member**. Substitutes are left out, so make theirs by hand if they took part.
- **Only announced results** (on by default) leaves out events that aren't locked yet. Pick one event to print just that event's certificates right after it is announced.
- Only final places count: at least 50% marks, verified, and ties decided.
- Names typed all in capitals or all in small letters print as "Riya Mathew". The screen warns if a name has letters the certificate fonts can't print (Malayalam, for example).
---

## Part C – tabulation room on the day

People: 1 chief tabulator, 1 intake desk, pairs of operator + verifier (about one pair per venue), and one stage manager per stage or room.

**Stage managers** (on a phone): open the site and choose your stage. When an event begins, press **Start**; when it ends, press **Mark completed** (starting the next event also completes the previous one). As each entry is called, tap **Present** or **Absent**. Participants see the progress live on their phones, and the tabulation room sees it under Control. Anyone marked Absent on stage appears as Absent in Marks entry already; the operator can change it if the judging sheet differs.

**Timers (open stage)**: open an event on the Stage screen. Each participant has a **⏱ Start timer** button: tap it the moment they come to the stage. They are marked Present, and their own countdown starts, so participants can start at different times.
- Each event uses the Manual's times, e.g. **Elocution**: Preparation 10 min, then Speech 5 min (warning 1 minute before the end); **Bible Reading**: finding the passage 1 min, then reading 4 min; **Recitation** 7 min; **Essay, Story, Poem Writing, Pencil Drawing, Cartoon, Clay Modelling**: topic and thinking time 10 min, then 30 min (Painting 45 min), with a warning 5 minutes before the end.
- When preparation ends, the row says **call to stage**; tap **Start speech** when the speaker begins. Writing starts by itself after the topic time.
- Warnings and **TIME UP** beep and vibrate the phone, and the box at the top of the screen lists everyone who needs attention. Tap **Finished** when the paper is collected or the speaker stops.
- **Start for all** starts everyone in an event together (e.g. Quiz). **Change** next to the timer sets other minutes for an event on that phone.
- Keep the Stage screen open; the phone's screen stays on while timers run. Timers are kept on that phone (they survive a reload), so one phone should run the timers for a stage or room.
- In a room (written and drawing events), several events can be on at the same time; starting one doesn't complete the others.

**Participants**: scan the QR code on their admit card, or open the website address followed by `/me.html` and type their chest number. They see each of their events, the stage, the planned time, whether it's on now or done, and where to go next. No sign-in is needed, and the page shows no names or personal details.


1. **Intake desk**: when an event's judging sheets arrive, open **Control**, tick **Sheets received**, and fill Venue and Operator. The Time column records who ticked it. Hand the sheets to that operator.
2. **Operator**: **Marks entry → pick the event.** Type each judge's marks in the order of the judging sheet (A, B, C…) and each judge's written total. Press **Enter** to jump to the next box. Rows save by themselves (green dot). Mark absentees under Attendance.
3. **The Check column must say OK.** It flags missing marks, marks above the maximum, and a judge whose written total doesn't match the marks. Ask the judge to confirm and initial any correction on paper.
4. **Verifier** (a different person from the operator): read every number on screen back against the paper, then tick **Verified**. The website doesn't let anyone verify marks they entered themselves; their Verified box stays greyed out. Under each row's **Check** you can see who entered it and who verified it, with the time. If anyone changes a mark afterwards, the tick clears, that person becomes "entered by", and someone else must verify again.
5. **Ties** for 1st, 2nd or 3rd show as **TIE**. The chief tabulator takes them to the committee and records the decision under **Results & ties**. A decision settles that tie only: if the marks of a tied entry are corrected afterwards, the places follow the marks again, and **Results & ties** and the Overview warn that the old decision is no longer used (if the entries are still tied at a different score, the committee decides again). Press **Clear old decisions** once checked.
6. When **Control** says **All events are ready**, release results: **Result slip** (one event, printable), **All results**, **Scoreboard** (Projector size), **Prathibha & Thilakam**.
7. **Lock each result once it is announced.** On the **Result slip**, the chief tabulator clicks **Mark as announced and lock**. After that, nobody can change that event's marks or tie decisions; the screens show **Announced** and who locked it. If a real mistake is found, the chief tabulator clicks **Unlock for a correction…**, writes the reason (kept in the audit log), fixes it, gets it verified again, re-announces and locks again.
8. **Every hour**: **Backup & audit → Download Excel backup** on the chief tabulator's laptop.

Rules used: Final score = (Judge I + Judge II) ÷ 2 (one judge for Quiz unless the Rules say 2). A place needs at least the minimum % (50%). Points 5/3/1 individual, 15/10/5 team. Kalaprathibha / Kalathilakam need at least 13 individual-event points. All of these can be changed under **Rules**.

---

## Part D – when something goes wrong

| Problem | What to do |
|---|---|
| "No access yet" after signing in | The admin hasn't added that exact Gmail address, or added a different one. Add it under Team & roles; the person reloads. |
| The sign-in window doesn't open | Allow pop-ups for the website in the browser, then try again. |
| "You're offline" | Keep typing. Marks are kept on that laptop and sent when the Wi-Fi returns. **Don't close the tab** until the banner disappears. |
| Can't change entries or clear marks | The year is **Live**. Switch it back to Setting up under Years only if a real correction is needed. |
| "Not allowed: check your role and the year's phase" | Your role doesn't permit that, or the year is archived. |
| "… saved this row while you were changing it. Your change was NOT saved" | Two people changed the same row at once. The website kept the first save and refused the second, so nothing was overwritten. The row now shows what was saved: check it against the paper and re-type if needed. Give each operator separate events to avoid this. |
| A participant's page says "schedule hasn't been published" | Open **Settings → Schedule** and click **Save and publish**. |
| A participant's page says "No events found" | Check the chest number on the admit card. If the Centre's form was changed, rebuild the event lists, then **Save and publish** the schedule again. |
| "Not allowed: the database rules need the update for certificate designs" | Publish the current `firestore.rules` (Part A, step A5). Certificates keep using the built-in design until then. |
| "Schedule saved … but the Auto-plan settings were not saved" | The security rules on Firebase are older than the website. Publish the current `firestore.rules` (Part A, step A5). The schedule itself was saved. |
| A Centre's file says "not a Kalamela Centre entry form" | The Centre changed sheet names, or sent a different file. Ask for the original registration form, filled in, without renaming sheets. |
| "Prathibha & Thilakam" says some participants with points have no gender | Set their gender under **Entries → Participants** before the year goes live. After going live it can't be changed. |
| A stage manager sees "No schedule yet" | The schedule hasn't been saved. An admin opens **Settings → Schedule**. |
| Marks boxes are grey and the screen says "Results announced" | That event was locked after announcement. Only the chief tabulator can unlock it, on the Result slip. |
| Entire site down, or the internet is gone for good | Use the latest **Excel backup** as a paper/Excel fallback and carry on by hand. Enter the marks later. |
| "Quota exceeded" or the site stops saving late in the day | The free daily limit was reached (see below). It resets at about 1:30 pm IST. To avoid it, see "Costs and limits". |

### Costs and limits
The free Firebase plan allows about 50,000 reads and 20,000 saves per day. A normal Kalamela day with 8–10 laptops should stay under that. To remove any risk on the day, you can switch the project to the **Blaze (pay as you go)** plan in Firebase (needs a card). At our size the cost is usually a few rupees. If you do, set a budget alert of ₹500 under **Usage and billing → Budget alerts**.

### Keeping it secure
- Turn on **2-Step Verification** for the Diocese Google account (myaccount.google.com → Security). Ask admins and the chief tabulator to turn it on for their own Gmail too.
- Give **Admin** to as few people as possible – usually the convenor and one deputy. The tabulation team only needs **Tabulator**.
- Remove helpers from Team & roles after each Kalamela.
- The audit log can't be edited or deleted by anyone. Use it if a mark is ever disputed. The Excel backup also lists who entered and who verified each row.

### Handing over to the next convenor
- The Diocese Google account owns everything. When responsibility changes, the Diocese changes that account's password and recovery phone; nothing else needs to move.
- Make the new convenor an **Admin** under Team & roles and give them this guide.
- Technical notes for anyone changing the website are in **README.md**.
