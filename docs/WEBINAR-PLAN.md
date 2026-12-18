# Credalti Live Classes: plan (draft for the owner's approval)

Status: **Approved by the owner on 2026-12-05 to build, step by step. Step 0 Level A is done: see `docs/WEBINAR-STEP0.md`. Step 1 Level A is done: see `docs/WEBINAR-STEP1.md`. Each next step still needs the owner's OK.**
Date: 2026-12-05. Modelled on STB Live's `docs/product/WEBINAR-PLAN.md` (branch `feature/phase-01-mvp`).

**Mockups (clickable):** https://claude.ai/artifact/P1f8ZnW7BnCx8W7YvJWmTN (private to the owner until shared).
See also `docs/STB-LIVE-CREDALTI.md` (offering Credalti inside STB Live calls, with Alti doing most of the
work). Six screens in Credalti's brand: registration page, phone reminders and countdown, host studio, attendee view on
a computer and on a phone, and the report after the class. Names and numbers in them are made up.

**Legal review is parked** (owner's partner, 2026-12-05: "we're gonna work that later"). This plan covers the
software. Product rules that Credalti's code **already** enforces still apply, because the app checks them
today: no outcome promises (`src/lib/compliance/guardrails.ts`), no "free" and no pressure in webinar copy
(`src/lib/webinars/check.ts`), signup and payment only in writing in the app, and the "schedule a call" feature
stays off (`NEXT_PUBLIC_CALLS_ENABLED`). §10 lists the open legal items for later.

**Text messages (owner's partner, 2026-12-05):** people who fill out the registration form and tick the text
box may get text reminders about that class. No cold calls and no cold texts. This changes a rule the app
enforces today (no SMS anywhere; §5 says what changes).

## 1. What Credalti is today (short read of this repo)

- **What it is:** a full-service credit repair company in Texas, English first and Spanish. The client signs a
  service agreement in the app, uploads ID, connects monitoring (IdentityIQ) and says which items are
  inaccurate; staff prepare and mail dispute letters in rounds from the console at `/equipo`.
- **Stack:** Next.js 16 (App Router), React 19, Tailwind 4, Supabase (Postgres, Auth, row level security on every
  table), zod, Claude API (letter wording, the assistant Alti, report intake), Lob (mail), WhatsApp Cloud API,
  email, n8n for scheduled jobs. Tests: vitest, with the real migrations running in PGlite
  (`src/lib/__tests__/db/`); CI runs typecheck, tests and build on every PR.
- **Hosting:** Render (`render.yaml`, free plan, `next start`) or Netlify (`netlify.toml`). With no environment
  variables the app runs as a demo with sample data.
- **Where customer data lives:** Credalti's own Supabase database. Credit data (reports, items, letters) never
  leaves it; HighLevel receives only stage events through an outbox, with no credit data
  (`docs/HIGHLEVEL.md`).
- **Sign-ups:** the client app's agreement flow and the chat signup with Alti (`/registro`); the sales invite
  link; the live funnel (`/live`: keyword → report upload → a personal video review → written signup).
- **Messages:** WhatsApp first, email second, never SMS; quiet hours, opt-out, dedupe
  (`src/lib/autopilot/`, `docs/AUTOPILOT.md`).
- **Calls:** "schedule a call with a person" is built and **off**. There is **no video in the app today**:
  webinars run on Zoom, Facebook, YouTube, Instagram or TikTok and the app only stores their links.

### What already exists for webinars (a lot)

`docs/WEBINARS.md` describes a working module (migration `0044_webinars.sql`, `src/lib/webinars/`,
`/equipo/webinars`): create and publish a class, the public registration page `/webinar/<slug>`, seven
WhatsApp/email reminders with consent and opt-out, the host's script and run of show (45 minutes), a live
console for the moderator (counters, copy-paste messages), attendance from Zoom's CSV, the day 2 and day 5
follow-ups, and a campaign scorecard (cost per signed client). The live funnel (`docs/LIVE-FUNNEL.md`) turns a
keyword or a tap into a report upload and a personal video review.

### What is missing for a webinar like STB Live's

| Missing | Today instead |
|---|---|
| Our own video stage (hosts on camera, attendees watching, "bring on stage") | Links to Zoom and social platforms |
| One link per class, a door (first name and phone) and a countdown lobby with "Turn on sound" | The class page shows platform buttons |
| Q&A with upvotes, moderated chat, polls, reactions inside our page | The platforms' own chats; the moderator pastes messages |
| A filter that holds personal details (account numbers, SSNs) before anyone sees them | Only the registration question is checked (`containsTaxpayerNumber` in `register.ts`) |
| A next-step card the host pushes to every screen | The host says it; the moderator pins a link |
| Attendance recorded automatically | Zoom CSV import, or marked by hand |

## 2. Recommendation: build it here, in Credalti, and copy STB Live's stage design

**Recommended: build the Credalti webinar in this repository, on Daily video, reusing STB Live's design for the
stage (not its code).** Reasons:

1. **Most of it already exists here.** Registration, consent, reminders, scripts, the console, attendance, the
   follow-ups and the scorecard are built and tested in Credalti. Running on STB Live would mean rebuilding them
   there, or splitting one class across two systems.
2. **Credit data must stay in Credalti.** In a credit class, people type their situation in the chat and Q&A
   ("I have 3 collections", a card number). Those messages are credit data the moment they are typed, so the
   chat and Q&A must be stored, filtered and moderated in Credalti's own database. On STB Live they would land in
   STB's database.
3. **Credalti already owns its registrants and reminders.** STB Live stores no contact details and has HighLevel
   send every reminder. Credalti stores its own registrants and sends WhatsApp and email itself, with consent,
   quiet hours, opt-out and dedupe already built. Adding texts (§5) fits that system.
4. **STB Live is not ready for a second organization yet.** Its own `docs/architecture/MULTI-ORGANIZATION.md`
   says organization branding and notices are done (Level A), but HighLevel and Daily credentials are still one
   per deployment (gap G-2) and recording and consent policy is not per organization (G-6), and both must land
   "before a second organization goes live in production". STB's webinar itself is also still a plan.
5. **The next step is a Credalti flow.** The offer card opens `/live` (report upload and video review) or
   WhatsApp: both are Credalti's.

**What we take from STB Live:** the stage design (one Daily room per class; host tokens that may admin
participants; attendee tokens that cannot send; "Bring on stage" and "Back to audience" through Daily's
`updateParticipant`; the large-call room setting), the countdown lobby's "Turn on sound" tap (STB's real phone
bug), the revision-hint plus cached-snapshot pattern for many viewers, and the step 0 proof before any build.

**Later, if wanted:** once STB Live's webinar and its multi-organization phase are done, Credalti could move
only the video stage to STB Live. Nothing in this plan blocks that.

**Not recommended:** keeping Zoom for the stage. It works today, but Zoom's chat and Q&A cannot run Credalti's
personal-info filter or claim rules, attendance stays a CSV, and the next step cannot be pushed to every screen.

## 3. The first class: "How credit repair really works, live with our team"

The idea: an hour live with the team. How credit repair works, what we can and cannot do, real questions
answered, and one next step. Seeing and hearing real people builds trust.

**Invitation:** "How credit repair really works. A live class with our team, 60 minutes." Never "free", no
pressure words (the existing check refuses them). English, with Spanish help in the chat (D-3).

**Run of show (60 minutes; the host studio's outline):**

| At | Min | Part | On screen |
|---|---|---|---|
| 0:00 | 5 | Welcome, meet the team | The host, a specialist and the moderator on camera, by name. Alti is not a presenter. |
| 0:05 | 10 | Your rights, in plain words | The credit report law: a copy, a dispute, an answer (from `src/lib/learn/` lessons) |
| 0:15 | 12 | What we can and can't do | You decide what is inaccurate; we prepare and mail the letters; nobody can promise what a bureau does |
| 0:27 | 10 | How a dispute round works | A sample round with made-up names: mailed, received, 30 days, the answer, the next round |
| 0:37 | 13 | Your questions, live | Top-voted questions; two or three people brought on stage for general questions |
| 0:50 | 5 | Your next step | The next-step card on every screen (§7) |
| 0:55 | 5 | Close and replay | Thank you; slides and the "Reading your report" guide come with the replay |

The existing 45-minute script (`src/lib/webinars/scripts.ts`) is rewritten to this 60-minute outline in step 3;
every line still passes the claim and webinar copy checks in both languages.

**The prize drawing: not in the first class.** Recommended replacement: every attendee gets the same thank-you
(the slides and the "Reading your report" guide) with the replay. Nothing to win, no chance, no entry. Reasons
on the software side: the app's review rules already refuse incentive words such as "sorteo" and "prize"
(`src/lib/reviews/reviews.ts`), a prize of credit repair service would have to go through the full agreement
flow anyway, and a drawing needs written official rules. The host studio mockup keeps a "Drawing" tab marked
off. Revisit with the lawyer (§9).

## 4. Step 0: proof that it works, before the build

Small, cheap and first, so nothing is built on a guess. Result: a short report with what passed, what failed and
the measured numbers. Only then step 1.

**Level A, local, no cost** (a throwaway spike in a separate folder, not merged):
1. Tokens: an attendee token cannot publish camera or mic; a host token can change other participants
   (Daily's test double, then the real token format checked against Daily's docs).
2. Stage: "Bring on stage" gives one attendee camera and mic; "Back to audience" takes them away; only a host
   can do it; each change is written to an audit row.
3. Personal-info filter: made-up account-like numbers, 9-digit SSN-like numbers and "my score is …" are held,
   never broadcast, and visible only to staff (reusing `containsTaxpayerNumber`).
4. Many viewers: 300 simulated viewers on a local stack read one cached class snapshot per revision; measure
   requests per second and database reads, so the Render free plan's limits are known before staging.
5. Attendance from join and leave events matches a scripted list of joins.
6. Text reminders with a mocked sender: only registrants who ticked the text box get texts; STOP stops them;
   quiet hours hold them; nothing goes to a number that did not register.

**Level B, staging, real Daily (needs the owner's OK and a Daily account; §8):** one Daily room with the
large-call setting, 15 minutes, the team on 3 or 4 devices plus up to 50 headless test viewers (Playwright with
fake camera and mic, made-up names). Checks: attendees cannot turn on a camera or mic; "Bring on stage" works
both ways; the next-step card reaches every screen within 2 seconds; sound starts on a phone after the lobby
tap; join time and CPU on a mid-range Android; nothing personal reaches Daily (participant names are a first
name and initial; chat and Q&A never go through Daily). If D-13 is decided: one text reminder to the team's own
phones through the chosen sender arrives and is not filtered.

**Level C, real devices:** one internal rehearsal with the real team on real phones (an iPhone and an Android)
and computers, using the real slides, before any customer is invited.

## 5. Step 1: one link, the door, and the lobby

**Changed by the owner on 2026-12-05:** no personal links. Each class has **one link** that anyone can be sent,
`/webinar/<slug>/sala`; to enter, a person types a **first name and a phone number**. Built at Level A: see
`docs/WEBINAR-STEP1.md`.

- **"In Credalti's room"** is a switch on the class (`webinars.live_room`, migration 0045), on by default for a
  new class, with **60 minutes** as the new default length. The class page shows "Enter the class" while live.
- **The door** (`src/lib/webinars/room/door.ts`). First name (letters only) and a US phone. The phone is how they
  get in and how we know whether they registered; it is **not** a consent to messages. No code is texted to
  check the number. One row per phone per class (`webinar_room_entries`): a phone that matches the class's
  registration means **registered and came** (the registration is marked attended, source "room"); any other
  phone is a **walk-in** for the team. Rejoining counts the entries; nothing is ever deleted.
- **Follow-ups only with their own box.** The door has a separate, unticked box: "Send me the slides and
  follow-ups about this class by WhatsApp (up to 3 messages)". Its version and the hash of its words are stored,
  as for the registration's consent. WhatsApp only: follow-ups are never texted.
- **Registrants don't retype.** A registrant's reminders carry the class's one link plus a signed pass (`?r=`)
  that names the registration, never the phone. The door then shows **"Continue as Rosa (•••• 0142)"** and
  "Not you?", so a forwarded reminder never shows a stranger the number: they type their own.
- **The device remembers them** for a rejoin (a signed, http-only cookie sent only to that class's room, kept a
  day past the class).
- **Countdown lobby:** the door opens 30 minutes before; before that, a countdown and "Add to calendar" (an .ics
  with the one link and nothing personal). Inside: "Welcome, Rosa", the countdown, "keep this page open and turn
  your sound on". At the start it shows "The class has started"; the video arrives in step 2.
- **Text reminders for registrants who ask for them.** The registration form of a live-room class gets a second
  box, unticked, apart from the WhatsApp/email box: "Also text me about this class… Up to 5 texts. Message and
  data rates may apply. Reply STOP to stop." Its words, version and hash are stored with the registration. Texts
  go only to people who ticked it, only about that class (confirmation, 1 day, 1 hour, "we're live", the
  replay), inside quiet hours, STOP and dedupe. The database now allows `sms` for those five reminders only, and
  refuses a text to a registration without the box ticked. The other automatic messages stay WhatsApp and
  email.
- **Decided (D-13, December 2026): no texts. Reminders go on WhatsApp through HighLevel**, where Credalti's
  WhatsApp already lives and the team already sends. The text box is hidden (`TEXT_REMINDERS_ON = false`); the
  text code and its database rules stay, unused. The app still decides every reminder and hands each one to a
  HighLevel workflow (`HIGHLEVEL_WHATSAPP_WEBHOOK_URL`); a STOP / BAJA answered on WhatsApp comes back through
  `/api/webhooks/highlevel/optout`. For a class in the room, the reminders before and during it carry the
  person's own link into the room. Setup steps: `docs/HIGHLEVEL.md` §5.

Tests: unit (the door's timing, names and phones, the pass, the cookie, the consents' words, the .ics), database
(the migration, row level security, the door route with registrants, walk-ins, rejoins and passes, and texts
refused without the box).

## 6. Step 2: stage and roles

- One **private Daily room per class**, created by the server when the class is published (Daily REST API, key
  in `DAILY_API_KEY`, server only). The large-call setting on.
- **Roles from the existing capabilities:** `webinars.manage` (administrator) = host; `webinars.view` = co-host
  or moderator; registrants = attendees. Meeting tokens are minted per person by the server, short-lived, with
  `canSend` false for attendees and participant admin for hosts.
- **Raise hand → Bring on stage → Back to audience**, with the "general questions only" notice shown to the
  guest before their camera turns on, and a host "mute guest" button.
- **Sizes (from Daily's docs, to re-check in step 0):** up to 200 per call by default and up to 1,000 on request
  to Daily support; above that, Daily's interactive live streaming (up to 100,000 viewers, 25 on camera) is a
  different setup and price. The first classes are expected well under 200.
- **Recording is off by default for new classes** (pilot revision to D-6). Each class has "Record the class" (opt-in,
  in the webinar form and in the studio's header); every viewer's screen shows REC while it records. The video
  room's own recording starts with the video (step F).
- New dependency: `@daily-co/daily-js` (free library; needs the owner's OK, D-2).

## 7. Steps 3 to 5: the show, engagement, the next step

**Step 3, the show.** The host advances a slide deck (images exported from Canva or a PDF, uploaded to the class)
and the run of show; every screen follows. Screen share is the fallback. State travels as STB Live does it: the
server keeps one snapshot per class; a revision number goes out (Daily app message or server-sent events) and
each viewer fetches the cached snapshot. Load test on staging with up to 300 simulated viewers before the first
real class.

**Step 4, engagement.**
- **Q&A** with upvotes and "answered"; **chat** with hide, mute and slow mode; viewers see staff messages and
  their own by default; **polls** stored as counts; **reactions** sent over Daily app messages and never stored.
- **Every message passes the personal-info filter before anyone else sees it.** A held message is shown only to
  staff, with "Delete" or "Rewrite as a general question", and the person is asked to write privately on
  WhatsApp. Staff messages pass `assertClaimGuardrails`.
- Chat and Q&A are stored in new Credalti tables, readable by staff by role as registrations are today, and kept
  for a set time (D-7).

**Step 5, the next step card.** The host pushes one card to every screen:
- **"Get your report reviewed by our team"** → the existing `/live?src=webinar&c=<tag>` flow (the person uploads
  their own report privately; a specialist sends a short video; signup is in writing in the app).
- **"Ask on WhatsApp"** → the existing keyword reply (CREDIT / CRÉDITO), tagged with the class.
- Not offered: a phone or video call to sell, or "free consultation" wording (the existing rules refuse both).
- Each tap is recorded (class, registration, time) for the report.

## 8. Step 6: after the class

- **Attendance** recorded from our room's join and leave times (Zoom's CSV import stays for Zoom classes).
- **The report** (mockup screen 6): registered, attended, stayed to the next step, tapped the next step,
  reports uploaded, videos sent, signed so far, peak viewers, questions, held messages, stage time, poll results,
  phone versus computer. It feeds the existing scorecard.
- **Follow-up:** the existing replay message and the day 2 and day 5 follow-ups, unchanged. HighLevel receives
  stage events only (registered, attended, next step tapped) through the existing outbox: never a report, a
  score or the text of a question.
- **Replay:** the existing replay link field, and the room's recording once the video is wired (step F; D-6 revised for the pilot, off by default).

## 9. Costs to approve

Nothing costs money by being built. Running it does. Prices below come from web search results on
2026-12-05 (Daily's own pages could not be opened from this session); **confirm on Daily's pricing page before
approving.**

| What | When | Estimate |
|---|---|---|
| Daily account for Credalti | Step 0 Level B | Free plan reported as 10,000 participant-minutes a month free |
| Daily minutes, step 0 Level B | One 15-minute test, ~55 participants | About 825 participant-minutes: inside the free minutes, otherwise under $5 |
| Daily minutes, a real class | Each class | 150 people × 60 min = 9,000 participant-minutes. Reported rate after the free minutes: about $0.004 per participant-minute (one Daily page lists $0.0059 per unmuted participant-minute). Two such classes a month ≈ $30–50 |
| Large calls over 200 | Only if needed | Ask Daily support; no price found |
| Interactive live streaming, recording, streaming out to Facebook or YouTube | Only if decided later | Separate Daily features with their own prices; quote first |
| Staging deployment and a staging Supabase | Step 0 Level B | Free tiers, if the owner does not already have one |
| WhatsApp reminders through HighLevel | From step 1 (D-13) | HighLevel's WhatsApp add-on, about $10 a month, plus about $0.0034 per Utility template (to confirm in HighLevel). No texts, so no A2P registration |

## 10. Open legal items (parked; for the lawyer, later)

Listed so they are not lost; not researched further in this pass: the Credit Repair Organizations Act
(disclosures, contract, 3-day cancellation, no fees before the work is done, no misleading claims); whether the
Telemarketing Sales Rule's credit repair advance-fee ban reaches a live video class or its follow-ups; Texas
Finance Code chapter 393 (registration, bond, disclosures); advertising rules for slides, the next-step card,
reminders and any recording; a prize drawing, if ever; recording consent (attendees may join from other
states); WhatsApp and text consent wording; how long chat and Q&A may be kept. The existing questions in
`docs/AGREEMENT.md`, `docs/SALES-FLOW.md` and `docs/SIGNUP-CHAT.md` cover part of this already.

## 11. Order and size

| Step | Depends on | Build size (rough) |
|---|---|---|
| 0 Proof | D-1, D-2; Level B needs D-4, D-5 | small |
| 1 Registration, link, lobby | step 0 report | small (most exists) |
| 2 Stage and roles | step 1 | medium |
| 3 The show (incl. load test) | step 2 | medium |
| 4 Engagement and the filter | step 3 | medium |
| 5 Next-step card | step 4 | small |
| 6 Report and follow-up | step 5; D-6 for replay | small |

Each step: plan → build on its own branch → tests (Level A) → staging (Level B) → real devices (Level C) →
owner sign-off → next step. Never production, never real customers from tests, made-up data only, nothing merged
into `main` without the owner's word.

## 12. Owner decisions

1. **D-1** Build here in Credalti on Daily (recommended), or wait and run on STB Live with a Credalti organization.
2. **D-2 — decided:** the `@daily-co/daily-js` library is added and Daily is the video provider ("connect all
   the real video"). Step F is built at Level A (`docs/WEBINAR-STEP3.md`); a Daily account is still D-4.
3. **D-3** The first class: title, 60 minutes (the existing script is 45), English only or English with Spanish
   help in the chat, or a separate Spanish class.
4. **D-4** A Daily account of Credalti's own (recommended: separate billing and nothing shared with STB), or a
   room on STB Live's existing Daily account.
5. **D-5** Approve step 0 Level B: 15 minutes, up to 50 test viewers, on staging; and say which staging site
   and Supabase project to use.
6. **D-6 — pilot revision.** New classes start with recording off, with an on/off switch per class (studio header and webinar
   form). Alti's answers are approved by the team during the first class; an administrator turns on Alti's
   autopilot once the team is happy with them (`docs/WEBINAR-STEP2.md`).
7. **D-7** How long chat and Q&A are kept, and who can read them (recommended: administrators and sales, as
   registrations today; deleted after a set time).
8. **D-8** The next step on the card: report review via `/live` and WhatsApp (recommended), anything else.
9. **D-9** The prize drawing: none, and a thank-you guide for everyone instead (recommended), or a drawing after
   legal review.
10. **D-10** Expected audience for the first class (under 200 needs nothing from Daily support).
11. **D-11** Whether classes also go out live on Facebook or YouTube (paid streaming-out, later), or social lives
    stay separate as today.
12. **D-12** Who is on camera (host, specialist, moderator) and who moderates the chat and the held messages.
13. **D-13 — decided:** no text messages. Class reminders go on WhatsApp through HighLevel (`docs/HIGHLEVEL.md`
    §5).
