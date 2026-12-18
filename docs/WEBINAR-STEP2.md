# Credalti Live Classes: step 2 report (Level A)

> Historical implementation notes. See [the current class runbook](WEBINARS.md)
> for video startup, attendance, capacity and follow-up procedures.

Date: 2026-12-06. Plan: `docs/WEBINAR-PLAN.md`. Mockups 3 (host studio), 4–5b (the class on a phone and a
computer) and 7 (Itzel and Alti's inbox).

**Level A only: local, made-up people, demo mode and an in-memory database (PGlite), nothing sent anywhere, no
cost, no new dependency, nothing deployed.** Levels B (staging, real providers) and C (real devices) have not
been run. There is no video yet: the room's video and its real recording come with Daily (step F), after the
setup.

## The owner's decisions in this step

- **The class runs inside the staff portal**, and several teammates can have it open at once, all seeing the
  same thing.
- **Alti's answers are approved by the team during the first class.** Once the team sees they're good, an
  administrator switches on **Alti's autopilot** and Alti posts on its own.
- **Recording is on by default, with an on/off switch** (D-6).

## What was built

| Part | Where |
|---|---|
| Migration 0046: the class's state (step, question on air, next-step card, recording, start and end, a revision number); every chat line, question, Alti draft and private message; votes; raised hands; taps on the next-step options; "Record the class" per webinar (on by default); Alti's autopilot switch (off by default) | `supabase/migrations/0046_class_room.sql` |
| The rules the database enforces: a line is never deleted; who wrote it and when never change; only an Alti draft's words can change; a held line (a personal detail) can never be made public; staff read, nobody else | same |
| What each screen sees (pure): one shared snapshot for viewers (posted lines only), a person's own private chat, and the team's full view (Alti's drafts, people who need a person, held lines, the same question grouped, hands) | `src/lib/webinars/room/classRoom.ts` |
| The class on the server: who the person is (the room's own pass, never their phone), slow mode (6 lines a minute), held lines, Alti's drafts (never twice, never a promise; posted at once only with autopilot), the private chat and its hand-off to a person, votes, hands, taps, and every team action | `src/lib/webinars/classServer.ts` |
| Alti's answer, shared by the website and the class (the class adds its own instructions) | `src/lib/site/askAltiServer.ts` |
| The viewers' route: the snapshot every 3 seconds (10 when the tab is hidden), "nothing changed" answered with an empty 204; post, vote, raise a hand, tap | `/webinar/<slug>/sala/clase` |
| The team's route: the full view every 2 seconds (204 when nothing changed), and one action per click | `/api/staff/webinars/<id>/class` |
| The class on a phone or computer, now live: the step and slide title, the question on air, the next-step card, REC while recording, the chat, questions and votes, the private Alti chat, raise hand | `src/components/site/LiveClass.tsx` |
| **The class studio** (mockups 3 and 7 in one screen): start / end, the clock, viewers, "Record the class", "Alti on autopilot" (administrators), the run of show (tap a step and every screen changes), what is on everyone's screen, the host's points and the team's cue for each part, the next-step card, and Alti's inbox: On air, Needs your OK (approve, edit, skip), Needs a person (answer in their private chat, or mark handled), Hands (bring on stage, up to 3), Chat (hide a line, write as the team) and Held | `/equipo/webinars/<id>/estudio` (`src/components/staff/webinars/ClassStudio.tsx`) |
| Itzel's 60-minute class, 7 parts, English and Spanish, with the slide title, her points and the team's cue for each part. **A draft for the owner's sign-off** | `src/lib/webinars/room/runOfShow.ts` |
| The webinar page links to the studio for a class in Credalti's room (and to the old console otherwise) | `/equipo/webinars/<id>`, the webinars list, the next-webinar card |

## Who can do what

- **Everyone on the webinar team** (administrator, specialist, sales: `webinars.view`) can run the class:
  start and end, steps, put a question on air, approve, edit or skip Alti, answer people, hands, recording.
- **Only an administrator** (`webinars.manage`) switches Alti's autopilot. It is one switch for every class, and
  the studio shows it to everyone.

## Privacy

- A line with what looks like a Social Security or ITIN number, an account number, a date of birth or a score is
  **held**: nobody but the team sees it, it can never be posted, and on the team's screens its digits are covered
  (••/••/••••), in case a screen is shared on the stream.
- Viewers are known by their room entry, never by their phone. The team's names on public lines are first names.

## Tests (Level A)

- `src/lib/__tests__/db/classRoom.test.ts` (14): the database, the routes' actions and the RLS on an in-memory
  Postgres: the room pass, held lines, 204, votes, slow mode, Alti's drafts and approve/edit, never a bad answer,
  autopilot (administrators only, tagged "auto"), the private chat and the hand-off, start and the recording
  switch, steps, on air, the next step, hands and the stage of 3, the team's words, hide, end, taps.
- `src/lib/__tests__/classRoom.test.ts` (11): the 7 parts add up to 60 minutes and **every line of the script, in
  both languages, passes the copy rules and the claim guardrails**; viewers never see drafts, held, skipped,
  hidden or private lines; questions; covered digits; the studio's demo class.
- `src/lib/__tests__/team.test.ts`: the new staff route checks the role on the server, and autopilot is
  administrators only.
- Full suite: 3,620 passed; 1 failing test is older and unrelated (`db/live.test.ts`, "the Webinars section
  reads the funnel's facts").
- Screenshots of the studio in demo mode (made-up people), 1440 px: approve, on air, next step, needs a person,
  chat with a held line, the recording switch. No browser errors.

## Not done yet, and why

| What | Waits on |
|---|---|
| The video itself and its real recording (Daily) | F: the Daily account and key (Grok's setup), and the owner's OK on the library |
| A run with real phones and many viewers | G: staging; then Level B |
| WhatsApp reminders going out | H: the HighLevel workflow (`docs/HIGHLEVEL.md` §5) |
| The reminders' timer | I: the cron on the host |
| The WhatsApp group tab from mockup 7 | Not built: the group lives in WhatsApp; the team watches it there |
| The after-class report (mockup 6) | After the first class |

## Notes for the team

- Until the video is wired, "REC" means the screens announce recording; nothing is recorded yet.
- "Watching" is counted on each server in memory (one server today), from the last 20 seconds.
- The script is a draft: the owner (and later the attorney) signs it off.
