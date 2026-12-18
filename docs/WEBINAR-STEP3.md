# Credalti Live Classes: step F report, the real video (Level A)

> Historical implementation notes. See [the current class runbook](WEBINARS.md)
> for video startup, attendance, capacity and follow-up procedures.

Date: 2026-12-07. Plan: `docs/WEBINAR-PLAN.md` (D-2 decided). Builds on `docs/WEBINAR-STEP2.md`.

**Level A only: local, made-up people, demo mode, no Daily account used, nothing deployed, no cost.** Daily's
documentation could not be reached from the build machine, so the calls to Daily's REST API follow its known
shapes and are **not verified yet**: they must be checked on staging (Level B) with a real key. Every call fails
soft: if Daily is missing or refuses, the class keeps running without video and the team sees why.

## What was built

| Part | Where |
|---|---|
| The library `@daily-co/daily-js` (free; loaded only when someone joins the video) | `package.json` |
| Daily's REST API on the server only (the key never reaches a browser): one private room per class (closes 3 hours after the class ends, up to 200 people, chat and pre-join screens off, camera and mic off on arrival), a personal pass per person, recording start and stop, the list of recordings and a download link | `src/lib/webinars/daily.ts` |
| Who gets which pass: viewers are audience (they can't send camera or mic), a viewer invited on stage is a guest, administrators are hosts, other staff co-hosts; the recording follows the class (on while it's live and "Record the class" is on) | `src/lib/webinars/classVideo.ts` |
| The viewer's pass (needs the room's own pass, never a phone number) | `/webinar/<slug>/sala/video` |
| The team's pass, recordings list, download, and recording sync | `/api/staff/webinars/<id>/class/video` |
| The video hook (join, leave, camera, mic, screen share, let someone on stage, mute them) and the video tiles | `src/components/video/` |
| The class on a phone or computer: the main picture (a shared screen first, else the host's camera), the host's camera in the corner while a screen is shared, the Credalti logo on the video, and the on-stage bar (camera and mic) for a guest | `src/components/site/LiveClass.tsx` |
| The studio: join with camera and mic, what the audience sees, guests on stage with Mute, Mic / Camera / Share screen / Leave, REC, and the recordings with Download | `src/components/staff/webinars/StudioVideo.tsx` |
| Tests (made-up people, a fake Daily) | `src/lib/__tests__/classVideo.test.ts` |

Branding: the whole picture is Credalti's own (Daily's call object, not Daily's ready-made screen). The
**recording** uses Daily's default layout, so it is not branded yet; a branded recording needs a custom layout
later. Attendance from Daily (who watched how long) is not built.

## Setup

1. The owner opens a Daily account for Credalti (D-4) and creates an API key there. Nothing is charged until
   use goes over the free minutes.
2. Put it in the environment settings as `DAILY_API_KEY` (never in chat or in the repo). Without it the class
   runs without video, and `/api/health` and the launch checklist say so.
3. Level B on staging: create a test class, open the studio, join, share a screen, open the viewer link on two
   other devices, raise a hand and bring it on stage, record a few minutes, then check the recording appears
   and downloads.

## Cost estimate (to confirm on Daily's pricing page)

About $0.004 per person per minute after 10,000 free minutes a month; cloud recording about $0.0135 per
recorded minute plus storage. Example: 100 people for 60 minutes is 6,000 person-minutes, inside the free
minutes if it's the only class that month; a 60-minute recording is about $0.81.

## Level B, part 1 (2026-12-07): Daily's API with Credalti's real key

Run from the build machine against Daily with the owner's key, a throwaway room (`lbtest0001`), made-up names,
nothing recorded, no cost. Result: the private room is created and found again on the second call; host and
viewer passes are issued, and the viewer's pass can't send camera or mic; starting or stopping a recording in an
empty room comes back as "nobody in the room", as the code expects; the recordings list reads; the test room was
deleted afterwards. **Still to do (part 2):** a real class on staging with two or three devices, a guest on
stage, a few minutes of recording and its download.

## The demo's live room (real video before the database)

The owner asked for real video on the demo site (Render, no Supabase yet). The demo has no login, so:

- **Host:** in the studio (`/equipo/webinars/w-demo/estudio`) type the host code and press "Join with camera and
  mic". The code is `DEMO_VIDEO_CODE` in the site's environment settings (8+ characters, chosen by the owner,
  never in chat or the repo). Camera, mic, screen share, guests' mute and the recording all work as in a real class.
  The recording follows the studio's "Record the class" switch.
- **Viewers:** open the demo class page (`/webinar/credito-en-vivo/sala`), come in through the door and open the
  class. They get a watch-only pass, and only while the host is in the room; until then they see the sample class
  and the page checks every 15 seconds. When the host has been gone a minute, viewers leave the room too, so no
  minutes are spent on an empty room.
- One room for the whole demo (`credalti-demolive`), rolling forward hour by hour. On a site with the database
  this is switched off: the route answers 404.
- Settings on Render: `DAILY_API_KEY` (Credalti's Daily key) and `DEMO_VIDEO_CODE`. Without either, the demo stays
  the sample.

Checked on 2026-12-07 against Daily with the real key: the host pass is issued, a wrong code is refused, a viewer
waits while no host is in, the recordings list reads. The picture and sound themselves (Daily's call engine and
WebRTC) can't run from the build machine: **the first real test is the owner's, on Render, with two devices.**
