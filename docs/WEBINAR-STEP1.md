# Credalti Live Classes: step 1 report (Level A)

> Historical implementation notes. See [the current class runbook](WEBINARS.md)
> for video startup, attendance, capacity and follow-up procedures.

Date: 2026-12-05. Plan: `docs/WEBINAR-PLAN.md` §5 (rewritten for the owner's decision: one link, and a door that
asks for a first name and a phone). Mockups: https://claude.ai/artifact/P1f8ZnW7BnCx8W7YvJWmTN

**Level A only: local, made-up people (555 numbers), demo mode, nothing sent anywhere, no cost, no new
dependency, nothing deployed.** Levels B and C have not been run.

## What was built

| Part | Where |
|---|---|
| Migration 0045: `webinars.live_room`; the registration's separate text box (its words' version and hash, never changed later); attendance source "room"; `webinar_room_entries` (one row per phone per class, never deleted, its consent never undone; admins and sales read it); texts allowed only for the class's five reminders, and only to a registration whose text box was ticked | `supabase/migrations/0045_live_classes.sql` |
| The door's rules: when it opens, the first name and phone, the masked phone, the two unticked boxes with versions and hashes, the signed pass for reminder links and the device's cookie, the one link, the .ics | `src/lib/webinars/room/door.ts`, `doorCopy.ts` |
| The door on the server: records the entry, matches the phone to the class's registration (marks it attended, source "room"), counts rejoins, adds a newly ticked consent and keeps an old one | `src/lib/webinars/roomServer.ts` |
| The class's one link: door → lobby with countdown → "The class has started" (the video is step 2). Before the door opens: countdown and "Add to calendar". Not indexed by search engines | `/webinar/<slug>/sala` (`src/app/webinar/[slug]/sala/`, `src/components/site/RoomDoor.tsx`) |
| Entry route (`POST /webinar/<slug>/sala/entrar`) and calendar file (`GET …/sala/calendario`) | same folder |
| The registration form of a live-room class: the separate, unticked text box, and "Add to calendar" on the thank-you | `src/components/site/WebinarRegistration.tsx`, `/api/webinars` |
| The team's webinar form: "In Credalti's room" switch, on by default, with 60 minutes as the new default | `src/components/staff/webinars/WebinarForm.tsx`, `/api/staff/webinars` |
| The class page shows "Enter the class" while a live-room class is on | `src/app/webinar/[slug]/page.tsx` |

## How the door works

- **Anyone with the link** types a first name and a phone. A phone that matches the class's registration counts as
  **registered and came**. Any other phone is a **walk-in** the team can see.
- **The phone is not a consent.** Follow-ups go only to someone who ticks the door's own box: "Send me the slides
  and follow-ups about this class by WhatsApp (up to 3 messages)". It is WhatsApp only, because carriers filter
  credit-repair texts.
- **Registrants don't retype.** Their reminder link adds a signed pass that names the registration, never the
  phone, so the door shows "Continue as Rosa (•••• 0142)" and "Not you?". If a reminder is forwarded, the other
  person sees only the last 4 digits and types their own details.
- **The device remembers them** on a rejoin. This uses a signed, http-only cookie that is sent only to that class's
  room. The pass and the cookie use the existing `UNSUBSCRIBE_SECRET` with their own prefix, so no new secret is
  needed.
- **No code is texted** to check the number, as agreed. Someone could type a number that isn't theirs. They would
  get in, but they would get no messages unless the box is ticked, and a ticked box with someone else's number is
  the known limit of not verifying.

## Results

- `src/lib/__tests__/webinarDoor.test.ts`: **15 unit tests pass**. They cover:
  - the door's timing (early, then open 30 minutes before, live, ended; a class not in the room or a draft has no
    door);
  - names and phones, including a number typed into the name field;
  - the strict schema and the masked phone;
  - the pass: it doesn't open another class and can't be changed or forged;
  - the cookie's scope and life;
  - the consents' words and hashes, and that every word on the door passes the public-copy rules;
  - the .ics: the one link and nothing personal.
- `src/lib/__tests__/db/webinarDoor.test.ts`: **8 database tests pass** against the real migrations with row level
  security:
  - the text box is recorded and never changes, and old consent words are refused;
  - a text is refused for a follow-up or for the 1-week reminder, and refused to a registration without the box;
  - a registrant enters, is marked attended from the room, and the answer never holds the phone;
  - a walk-in from a forwarded link is recorded with no consent;
  - a rejoin is counted and keeps the earlier consent;
  - "Continue as Rosa" works from the reminder pass and from the device's cookie, and a forged pass is refused;
  - bad input is refused;
  - an entry can't be deleted or rewritten, and only admins and sales can read entries.
- The step 0 tests and the existing webinar tests still pass (93 unit and 51 database tests in those files).
  `npm run typecheck` is clean. Two site-wide checks caught real slips during the run, both fixed: the gold text on the door is now marked as sitting on navy, and the door cookie is listed as "not a WhatsApp template".
- **Full suite:** 3,590 tests pass. The only failure is `db/live.test.ts` ("the Webinars section reads the funnel's facts"), which
  was already failing before step 0 and is unrelated.
- **Seen in a phone-size browser (demo mode):** the door, the lobby after entering, and the countdown with "Add to
  calendar". There were no page errors. These screenshots were for checking only and are not committed.

## Choices made (say if any should change)

- **Follow-ups are WhatsApp only, never text.** This matches the rule already in the database and the carriers'
  filtering. Texts are only for the class's own five reminders, and only with the registration's text box ticked.
- **The text box appears only on classes in Credalti's room**, because its texts carry the room's link.
- **The WhatsApp/email box's words did not change.** They still end "Never by text message". That is true for that
  box, but next to the new text box it may read oddly. Changing it means a new version of those words, which I
  can do if you want.
- **The door opens 30 minutes before the start and closes at the end.** After the class, the room links to the
  class page for the replay.
- **A published class can still switch "In Credalti's room" on or off.** Say if it should lock once published,
  like the link does.

## Still needed (Levels B and C, unchanged from step 0)

1. D-4: Credalti's own Daily account (for the video, step 2).
2. D-5: the staging site and Supabase project, and your OK for the test there.
3. **D-13: who sends the texts** (HighLevel recommended), which number, and whether it already has a registered
   business texting number (A2P 10DLC). Until then nothing sends texts: the reminder job for texts is written
   (step 0) but not switched on.
4. D-2: OK to add `@daily-co/daily-js` when step 2 wires up the video.

## Next: step 2 (needs your OK)

The stage and roles in the room: Itzel's camera and screen, the team as cohosts, raise hand and bring on stage.
This needs the Daily account (D-4) to go past Level A.
