# Credalti Live Classes: step 0 report (Level A)

Date: 2026-12-05. Plan: `docs/WEBINAR-PLAN.md` §4. Mockups: https://claude.ai/artifact/P1f8ZnW7BnCx8W7YvJWmTN

**Level A only: local, made-up people, no video provider, nothing sent anywhere, no cost, no new
dependency.** Levels B (staging with a real Daily room) and C (real phones) have not been run; they need the
items at the end.

The plan called for a throwaway spike. Instead, step 0 was written as the real, pure building blocks of the live
room (`src/lib/webinars/room/`). They have no outside services and full tests, so steps 1 to 5 build on them
instead of rewriting a spike. Nothing is wired to a screen or a route yet.

## Results

All 30 tests in `src/lib/__tests__/webinarRoom.test.ts` pass, and `npm run typecheck` is clean. The full suite has
3,567 passing tests and one failure, `db/live.test.ts` ("the Webinars section reads the funnel's facts"). That
test fails the same way without this change, so it was already broken and is not caused by this work; it is
left for a separate fix.

| # | Item (plan §4) | File | Result |
|---|---|---|---|
| 1 | **Room passes.** An attendee cannot send camera, mic or screen. A host or cohost can change other people. The name shown is "Rosa G." only. The pass has no phone, email or credit detail, and expires 30 minutes after the class (6 hours at most) | `room/roles.ts` | Pass (made-up test double; the real token format still has to be checked against Daily at Level B) |
| 2 | **Stage.** Raise hand → bring on stage → back to audience, and mute. Only staff bring people up, nobody raises another person's hand, at most 3 guests are on stage, and a guest may step down. Every move returns an audit row and the permission change for the room | `room/stage.ts` | Pass |
| 3 | **Personal-info filter.** A Social Security or ITIN number, an account-like number, a date of birth or a score ("my score is 580", "tengo 612 de puntaje") is held, and only the team sees it. Ordinary questions go through | `room/messages.ts` | Pass (14 cases, English and Spanish) |
| 3b | **Alti and the team** (from the mockups). In the public chat Alti only drafts, and a teammate approves, edits or skips; an edit that promises a result is refused. In the private chat Alti answers the person directly, and nobody else sees it. Alti never promises a result or repeats a personal detail. Call requests, upset people, file changes and held details go to "Needs a person". The same question asked many ways is grouped for "On air" | `room/messages.ts` | Pass |
| 4 | **Many viewers.** 300 viewers polling every 3 seconds for 10 minutes, with the host changing something once a minute | `room/snapshot.ts` | Pass. Measured: **60,000 requests (100 a second), 10 full database reads (one per change), 600 small revision reads (one a second), 95% of polls answered "not modified"** |
| 5 | **Attendance** from join and leave events. Rejoins add up, only class time counts, a visit left open closes at the end, a stray "leave" is ignored, and the peak number of viewers is found | `room/presence.ts` | Pass |
| 6 | **Text reminders, fake sender.** Texts go only to people who ticked the text box. STOP stops them and quiet hours hold them. Each text goes once (claimed before sending, so a second run sends nothing). Someone who registers on the day gets the confirmation, not a late reminder. The words are about the class only, end with how to stop, and pass the copy checks | `room/textReminders.ts` | Pass |

### What the numbers mean for hosting

At 300 viewers the class screen costs about 100 small requests a second on our server. The database sees one
small read a second, plus one full read each time the host changes something. That load suits a paid always-on
plan. On Render's free plan the server sleeps when idle and wakes slowly, so a class should not run on the free
plan. This will be measured for real at Level B.

## Decisions taken as recommended (say if any should change)

- D-1: build here in Credalti on Daily.
- D-6: recording off.
- D-8: the next step is report review through `/live` and WhatsApp.
- D-9: no prize drawing.

D-2 (the `@daily-co/daily-js` library) is **not needed yet**. Nothing was added.

## What step 0 still needs (Level B and C)

1. **D-4: Credalti's own Daily account** (you said you'd open one). Its free tier is listed at 10,000
   participant-minutes a month; check current prices before any paid use. The key goes into the staging
   environment's settings as `DAILY_API_KEY`, never in chat.
2. **D-5: which staging site and Supabase project to use**, and your OK for the 15-minute test: one room, the team
   on 3 or 4 devices, and up to 50 headless test viewers with made-up names.
3. **D-13: who sends the texts.** HighLevel is recommended. Also: which number, and whether the HighLevel
   sub-account already has a registered business texting number (A2P 10DLC).
4. **D-2: OK to add `@daily-co/daily-js`**, the free browser library for the video, when we wire up the room
   (step 2).

## Next: step 1 (needs your OK)

Step 1 covers the personal join link (stored only as a hash), the countdown lobby `/webinar/<slug>/sala`, the
separate text-reminder box on the form, the migration that allows `sms` for webinar reminders only, add to
calendar, and 60 minutes as the default length. All of it can be built and tested at Level A while the Daily
account and the decisions above are pending.
