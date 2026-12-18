# The live funnel: webinars and ads → a word or a tap → a personal video

**January launch.** Present Credalti Complete only in the live session,
private review, video and written invitation. The client decides whether to
start. Staff cannot enable a second offer in this release.

Credalti's specialist-led live webinars (Zoom, Facebook, YouTube, Instagram,
TikTok) and its ads end with one call to action that works on a phone: **send
a word, or tap a link**. Never a QR code (people are watching on the phone
they would scan with).

| Step | Who | What happens | Where it lives |
| --- | --- | --- | --- |
| 1 | Viewer | Sends **CREDIT** to our WhatsApp, comments a word, or taps the link in the comments, the bio or an ad | WhatsApp, HighLevel / ManyChat, `/live` |
| 2 | Alti (AI, labelled) | Answers once, automatically, with the link to `/live` carrying the keyword and the campaign; the lead appears in the Lead Manager tagged with where it came from | `src/app/api/webhooks/whatsapp/route.ts`, `src/lib/live/` |
| 3 | Viewer | On `/live`: first name, WhatsApp number, optional email, state (Texas only proceeds), language, goal, two consents; then uploads **their own** report (annualcreditreport.com or IdentityIQ) | `src/app/live`, `/api/live`, `/api/live/report` |
| 4 | Team | Reads the AI report reader's **review overview**, records a 2–5 minute screen-and-camera video in the browser, sends its private link on WhatsApp with one tap | `/equipo/revisiones` |
| 5 | Viewer | Watches the private video, then starts **Credalti Complete** in writing or chats with the team | `/v/[token]` → `/onboarding?…&option=complete` |

Nothing in the signup's rules changes: the agreement, its disclosures, the 3
business days to cancel, the client deciding what is inaccurate. Code:
`src/lib/live/` (keywords, replies, stages, overview, packages, copy, text,
templates, sms, server, data, badge, demo), `src/components/live/`,
`src/components/staff/live/`. Database: `supabase/migrations/0043_live_funnel.sql`.
Tests: `src/lib/__tests__/live.test.ts` (the rules, the words, the
invariants) and `src/lib/__tests__/db/live.test.ts` (the migration, row level
security and every route against a real database with a mocked WhatsApp).

## The scripts

### The host (live)

> For a private report review, send the word **CREDIT** to our
> WhatsApp or tap the link in the comments or our bio. Alti, our AI
> assistant, will guide you to the private form. Please keep your personal
> information out of the chat. With Credalti Complete, you decide what
> looks wrong. Our team prepares and mails your letters. We charge you
> each month after mailing that month's letters. Credit monitoring costs extra.

### En español

> Para pedir una revisión privada de tu reporte, manda la palabra **CRÉDITO**
> a nuestro WhatsApp o toca el enlace en los comentarios o en nuestra bio.
> Alti, nuestro asistente de IA, te guía al formulario privado. Evita poner
> datos personales en el chat. Con Credalti Complete, tú decides qué te
> parece incorrecto. Nuestro equipo prepara y envía tus cartas. Te cobramos
> cada mes después de enviar las cartas de ese mes. El monitoreo se paga aparte.

Say it two or three times during the live (after the main explanation, at the
Q&A, at the close), and pin the link comment. On Zoom put the WhatsApp number
and the link in the chat; on Instagram and TikTok, "link in bio".

What the host never says: that anything will come off a report, points or
dates, "guaranteed", "free", "today only", or which items someone should
dispute. Results vary; the bureaus decide; the person decides what is
inaccurate.

### The moderator (the owner, in the comments)

- Pin: «Send CREDIT to our WhatsApp {number}, or tap: {APP_URL}/live?src=webinar&c={campaign}».
- When someone asks "how?": "Send CREDIT to our WhatsApp, or tap the pinned link. A person answers."
- When someone writes their situation in public ("I have 3 collections"):
  "Please keep personal details out of comments and messages. Use the private upload form for documents."
- Never answer prices, results or legal questions in the comments: "Great
  question, send it to us on WhatsApp and a person answers you there."
- Delete comments that post a phone number, an account number, a Social
  Security number or a date of birth, and tell the person to write privately.

### The sales lead answering private messages

The keyword's automatic reply goes out by itself; the conversation then
belongs to a person (`/equipo/leads`). The WhatsApp quick replies below are
also worth saving as approved saved answers (`/equipo/respuestas`).

## WhatsApp quick replies

Save these in WhatsApp Business (Settings → Business tools → Quick replies) or
as saved answers. Each passes the claim rules; none promises a result.

| Shortcut | English | Spanish |
| --- | --- | --- |
| `/link` | Here is your link to get your credit report reviewed by our team, at no cost: {APP_URL}/live?src=whatsapp | Aquí está tu enlace para que nuestro equipo revise tu reporte de crédito, sin costo: {APP_URL}/live?src=whatsapp&lang=es |
| `/report` | You can get your reports at annualcreditreport.com, the official site where the law lets you get them at no cost. Save each one as a PDF and upload it on your link. Never send us your Social Security number. | Puedes sacar tus reportes en annualcreditreport.com, el sitio oficial donde la ley te permite sacarlos sin costo. Guarda cada uno como PDF y súbelo en tu enlace. Nunca nos mandes tu número de Seguro Social. |
| `/video` | Thanks! A person on our team is reviewing your report and will send you a private video link here. Then you decide. | ¡Gracias! Una persona del equipo está revisando tu reporte y te manda aquí un enlace a un video privado corto. Luego tú decides. |
| `/packages` | Review Credalti Complete and its approved costs at {APP_URL}/precios before sharing documents. Monitoring is a separate subscription. Check renewal and cancellation with the provider. Credalti earns a commission. | Revisa Credalti Complete y sus costos aprobados en {APP_URL}/precios antes de compartir documentos. El monitoreo es una suscripción aparte. Confirma la renovación y cancelación con el proveedor. Credalti recibe una comisión. |
| `/results` | Nobody can promise a result: the bureaus decide, and results vary. You decide what is inaccurate on your report, and we explain everything before you sign. | Nadie puede prometer un resultado: los burós deciden y los resultados varían. Tú decides qué es inexacto en tu reporte, y te explicamos todo antes de firmar. |
| `/texas` | Right now we serve Texas only. If you live in another state, leave your email on your link and we'll write when we open there. | Por ahora solo atendemos en Texas. Si vives en otro estado, deja tu correo en tu enlace y te escribimos cuando abramos ahí. |

## Step 2: keyword auto-replies on WhatsApp

A WhatsApp message from a number with **no account** that **is** a keyword
(and nothing else) gets one automatic reply, instead of the usual one-time
greeting:

> 🤖 Alti · AI assistant
> Thanks for writing to Credalti! Here is your link to have our team review
> your credit report, at no cost: https://…/live?src=whatsapp&kw=credit&c=webinar-nov&lang=en
>
> A person on our team will also answer you right here. Reply STOP if you
> don't want automatic messages.

(Spanish for a Spanish keyword: «¡Gracias por escribir a Credalti! Aquí está
tu enlace…».) The words are fixed (no model writes them) and pass the claim
rules, the advertising rules and the staff reply rules (`funnelWordsProblem`).

- **Keywords**: `LIVE_KEYWORDS`, comma-separated, each `WORD` or
  `WORD=campaign`. Empty: `CREDIT, CREDITO, WEBINAR`. Case, accents,
  punctuation and emoji do not matter ("Crédito!" counts); the message must be
  the word alone, or the word and a `#campaign` tag (what `/live`'s WhatsApp
  button prefills: `CREDIT #webinar-nov`). "I need credit help" does not count.
  A keyword can never be an opt-out or opt-in word (STOP, BAJA, START, ALTA…):
  those are dropped from the list.
- **The lead**: created (or updated) in the Lead Manager before the message is
  stored, so its first touch is the funnel's: tag `webinar`, the keyword, the
  campaign. First touch wins, as everywhere.
- **Once**: one reply per inbound message ever (`live_replies.inbound_ref` is
  unique, claimed before sending), and none again for the same person and
  keyword within **7 days** (`REPLY_WINDOW_HOURS`). Another keyword is another
  reply.
- **STOP / BAJA**: a number that opted out gets nothing.
- **Quiet hours (9 p.m. – 8 a.m. on their clock, Texas when unknown)**: the
  existing lead greeting answers a message the person just sent whatever the
  hour (it is a reply, not an outreach), and the keyword reply does the same,
  but only for a message sent in the last 5 minutes; a delivery that arrives
  late is left for a person.
- **A client** (a number with an account) gets the client assistant, as before.
- The sales channel ping (`SALES_WEBHOOK_URL`) fires once per reply sent.
- Without a database (the demo) the same words go out, deduplicated in memory.

## Instagram and Facebook comments

"Comment INFO and we'll send you the link" works today through HighLevel or
ManyChat, which already hold Meta's permission to send a private reply to a
comment. Building Meta's own private-reply integration in the app needs a Meta
app review (instagram_manage_comments, pages_messaging) and is **next**, not
built.

**Pick a neutral word.** Comments are public: "CREDIT" or "REPAIR" under a
post tells everyone the person has credit problems. Prefer **INFO** or
**LINK** for comments. Do not use **START** (or STOP, ALTA, BAJA): those are
the opt-in and opt-out words on WhatsApp and SMS. Keep CREDIT for WhatsApp,
which is private.

### HighLevel (Automation → Workflows)

1. Create a workflow, trigger **Facebook / Instagram comment on a post**
   (choose the page or account; "contains" the word **INFO**; optionally
   only on one post or the live).
2. Action **Instagram / Facebook interactive messenger → Reply in private
   message** with the text below (the link carries the source:
   `src=ig-comment` or `src=fb-comment`, and the campaign `c=`).
3. Optional, to get them into the Lead Manager right away: a **Wait for reply**
   asking for their WhatsApp number, then **Custom webhook**:
   `POST {APP_URL}/api/webhooks/live`, header `x-credalti-secret:
   {LIVE_FUNNEL_WEBHOOK_SECRET}`, JSON body:
   `{"phone": "{{contact.phone}}", "firstName": "{{contact.first_name}}",
   "email": "{{contact.email}}", "platform": "instagram", "source": "comment",
   "keyword": "INFO", "campaign": "webinar-nov", "locale": "en"}`.
   Include `eventId` with the original comment or handoff ID for retry tracking.
   Without it, identical handoffs are deduplicated by their allowed fields.
   The comment and phone number alone create a lead without permission for
   outreach. When the person explicitly agrees, pass the exact words they saw
   in `consentText` and the original agreement time in `consentAt` (ISO 8601
   with a time zone). Missing, invalid or future times leave the contact
   without a new grant. For example, “I agree that Credalti may contact
   me on WhatsApp about my report review.” Email permission is separate.
   The app records an accepted handoff in `live_leads.comment_received_at`.
   Retry HTTP 5xx responses with the same event ID.
4. Optional: a public reply to the comment, "Sent you a DM!" (never anything
   about their credit).

### ManyChat (Automation → New automation)

1. Trigger **Instagram → User comments on your post or reel** (or Facebook
   comments), keyword **INFO**, "Comment Reply" on.
2. Send a **message** with the text below (button "Open my link" to the
   `/live` link with `src=ig-comment&c={campaign}`).
3. Optional: **Collect user data → Phone**, then **Actions → External request**:
   `POST {APP_URL}/api/webhooks/live`, header `x-credalti-secret`, body as above
   (`{{phone}}`, `{{first_name}}`, `{{email}}`).

### The private message, exact words

- **EN:** "Hi! Thanks for your comment. Here is your link to get your credit
  report reviewed by our team, at no cost: {APP_URL}/live?src=ig-comment&c={campaign}
  A person on our team answers on WhatsApp too. Reply STOP to stop messages."
- **ES:** "¡Hola! Gracias por tu comentario. Aquí está tu enlace para que
  nuestro equipo revise tu reporte de crédito, sin costo:
  {APP_URL}/live?src=ig-comment&c={campaign}&lang=es Una persona del equipo
  también responde por WhatsApp. Responde BAJA para no recibir más mensajes."

### The endpoint: `POST /api/webhooks/live`

The same trust as the HighLevel webhook: a shared secret in
`x-credalti-secret` or `Authorization: Bearer`, checked in constant time;
without `LIVE_FUNNEL_WEBHOOK_SECRET` every delivery is refused (503).
Rate limited, 16 KB at most. Body: `phone` (required, a US number), optional
`firstName`, `email`, `state`, `locale`, `platform` (instagram, facebook,
tiktok, youtube, zoom…), `source` (comment, bio, ad, webinar), `keyword`,
`campaign`, `consentText`. Any field named like a Social Security number, a
date of birth or a card number is dropped unread (its name is logged). A state
we have not opened goes to the waitlist; Georgia is refused; a client is left
alone. Nothing is sent to the person from here. Answers
`{ ok, outcome: created | updated | waitlisted | state_blocked | existing_client }`.

## SMS (off by default)

The owner says texting these leads is cleared with his attorney. The SMS
channel is built **off**, behind `SMS_FUNNEL_ENABLED=on` plus
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`.

**Read this first.** US carriers and Twilio list credit repair among the
restricted (often forbidden) categories for business texting: an **A2P 10DLC
campaign for credit repair may be rejected**, and unregistered traffic is
filtered or blocked. Register the brand and the campaign, and turn this on
only after it is approved. **WhatsApp stays the default.**

What it may send, and only this (`src/lib/live/sms.ts`, the only file in the
app that sends a text message other than a login code):

1. the keyword reply to a person who **texted the keyword** to our number
   (`/api/webhooks/sms`, Twilio's signature checked);
2. their video's link, to a person who texted the keyword or **ticked the SMS
   consent on `/live`** (the box shows only while SMS is on; its words are
   stored with the lead).

Every text carries "Reply STOP to opt out" and passes the claim rules. STOP /
START received by SMS are recorded (`live_sms_opt_outs`; Twilio also answers
STOP itself); a WhatsApp BAJA/STOP blocks SMS too. Quiet hours and the 7-day
dedupe apply as on WhatsApp; a video link by SMS is never sent in quiet hours.
Client follow-ups, the autopilot, reminders, billing and everything else keep
the "never SMS" rule: nothing there imports the SMS adapter, the integrations
folder holds no SMS file, and the tests hold both.

## Step 3: `/live`

Public, phone first (one column, 56 px buttons, nothing wider than 390 px),
English first with "Español" one tap away, the website's navy and gold, Alti
waving (`AltiWaveLoop`) beside his labelled greeting. Kept out of search
engines (a campaign page).

- **Chat with our team**: WhatsApp with the keyword prefilled
  (`CREDIT #campaign`), so the person gets the link and a person answers.
- **Get my credit report reviewed**: the form (first name, US WhatsApp number,
  optional email, state, language, goal) and two required consents:
  messages, and storing their report for review (deleted after 30 days if they
  don't sign up). The exact words are stored with the lead. Only an opened
  state proceeds (Texas today); another state gets the existing waitlist;
  Georgia gets the restricted-state message. Never a Social Security number, a
  date of birth or a card number: there is no field for them, and the page says so.
- **The report**: 1 to 3 files (a PDF or a saved page; one per bureau from
  annualcreditreport.com, or one 3-bureau report), up to 20 MB each, with a
  5-minute guide to annualcreditreport.com ("the official site where the law
  lets you get your reports, at no cost"; enter the SSN only there), and the
  IdentityIQ option with the existing commission disclosure.
- **Where they came from**: `src`, `kw`, `c` (and `p`) on the link, plus the
  ad tags the Ads Manager already keeps in the browser (first touch, 28 days:
  `src/lib/ads/capture.ts`), go into the lead's first touch.
- The word "free" is never used: the review is "at no cost".

### From a class («Request my private report review», docs/WEBINARS.md)

A class page's «Request my private report review» button and its short link
(`/webinar/<slug>/empezar`) land here with `from=class`, `w=<webinar id>`,
`src=webinar`, `c=<campaign tag>`, `p=<platform>` and the `utm_*` tags. Then:

- **«What happens next»** comes first, above the form (no "home" choice): share
  your report → a person on our team records a short video explaining it →
  you decide whether to start Credalti Complete (charged each month right
  after your letters are mailed), or not; with "you decide what is
  inaccurate… results vary". A "Chat with our team on WhatsApp" link stays
  under it. Credalti Complete only on this page, for now.
- **A Texas registrant is not asked again**: known by the httpOnly cookie
  (`offerToken.ts`), the form shows their first name and "your WhatsApp
  number ending in 0142" (and hides the email field when they gave one),
  with «Use a different number». It sends `fromRegistration: true` instead of a
  number; `/api/live` reads the cookie and uses the registration's number and
  email. A missing or expired cookie answers `code: "registration"` and the
  number field shows. The two consents are asked as always, never pre-ticked.
- **Credited to the webinar**: `w` goes into the lead's first touch as
  `webinarId` (`keywords.ts` `originFromParams`, `server.ts`
  `ensureFunnelLead`), which the Webinars section reads (`leadTags`).
- In the demo the tap is counted in the browser (`webinars/offerDemo.ts`).

## Step 4: report intake and the review overview

- The files go to the private **live-reports** bucket (administrators and
  specialists may read; only the server writes). The AI report reader
  (`docs/INTAKE.md`: the same model, schema and validation) reads each one
  after the upload answers (the person can close the page); the cron retries
  a reading that did not finish. Readings of several files are merged (each
  bureau from the newest file); scores are dropped.
- The **review overview** (`src/lib/live/overview.ts`, words in `text.ts`):
  plain counts (accounts, open, collections, late payments, charge-offs,
  inquiries, public records; an account on several bureaus counted once), per
  bureau; **what the law lets them dispute** (inaccurate, incomplete or
  unverifiable, § 611; the § 605 time limits); each negative item's § 605
  date; **what the data checks noticed** (`docs/DATA-CHECKS.md`; never a
  verdict); how many items the reader was not sure about; credit-building
  basics and **how Credalti Complete works**. Explain who prepares and
  mails the letters, how the signed plan is billed and what monitoring costs
  separately. Quote only an approved Complete plan from `publicPlans`.
  The client decides what is inaccurate. Avoid predictions about scores
  or promises to remove items.
- Without an API key the reading is the simulated one, labelled, and can never
  be imported into a case.

## Step 4: the personal video (`/equipo/revisiones`)

Group 3 · Lead Manager, `reviews.video` (administrators and specialists; sales
sees the stage in the Lead Manager, never the report). The red circle on Lead
Manager adds the reviews waiting for a person.

- **Record video** opens a recording view that covers the console and shows
  only this person's overview and the script, so sharing "this tab" never
  shows anyone else. The browser's screen share (this tab offered first), an
  optional camera bubble and the microphone are mixed on a canvas
  (MediaRecorder, WebM). 3-second countdown, up to 5 minutes (it stops by
  itself), aiming for 2–5. **Retake**, or **trim** the start and the end: the
  kept part is recorded again, so what was cut is not in the uploaded file.
  The file goes straight to the private **live-videos** bucket through a
  one-time signed link; the server checks its first bytes. On a phone (no
  screen recording) the screen says to use a computer.
- **The script** (2 to 5 minutes) sits beside the recorder, with the "never"
  line.
- **Send**: WhatsApp with one tap (plain text inside the 24 hours after their
  last message; outside, only the template `credalti_video_revision` once
  approved in Meta and listed in `WHATSAPP_APPROVED_TEMPLATES`); by email (the
  member's own mail app opens with the message); by text message only when SMS
  is on and allowed; or copy. Each send makes a **new link** (the earlier one
  stops working) valid **14 days**, and sets the lead's "Invited".
- **Tracked**: sent, opened (the page ran in a browser, so a link preview does
  not count), watched (80 % or to the end), «Get started».
- **Signed**: «Import as the first report» puts the reading into the case
  through the existing import (`reports.import`; the same rules as any report);
  the funnel's copy is then deleted.

### The video page `/v/<token>`

The page shows the private video through a short-lived signed link, the
viewer's first name, «Get started · Complete» and «Chat with us». It omits
report data, uses a generic link-preview title and is excluded from indexing.
The invitation opens the Complete signup flow.

    /onboarding?n=<first name>&g=<goal>&s=<state>&r=<salesperson>&lang=<en|es>&option=complete

Use only Complete links in January. Onboarding and signup handle older
`option=diy` and `o=diy` links by opening Complete without a comparison.
The client still reviews the price, disclosures and agreement before signing.

In the demo, a video "sent" from the review queue gets its lead's own link
(`/v/demo-rosa`, `/v/demo-210`; `/v/demo` is Angela's), and what the person
does there (watched, «Get started») is kept in that browser, so the review
queue's stage line and the Webinars live console move with it.

## The Lead Audit

A one-click, printable credit audit for the person (December 11, 2026; the
"Simple Audit" Credit Repair Cloud offers; migration `0051_report_imports.sql`).
On a review in `/equipo/revisiones`, under the personal video, and on a
client's Reports tab (`docs/FULFILLMENT.md`, "Importing a credit report").

- **Generate Lead Audit**: English or Spanish (the lead's language by
  default), from the review's reading. Kept as it was generated
  (`lead_audits.snapshot`, `src/lib/audits/leadAudit.ts`): a later report
  never changes an audit already sent.
- **What it shows**, only from the report: each bureau's current score as a
  plain number, the report's date and a note on the score model (no change,
  no trend, no gauge, no arrow, no green or red); the negative accounts and
  public records as **"Items you may want to review" / "Cuentas que quizá
  quieras revisar"**, with creditor, type, status, dates and balance, and the
  bureaus that list them; the key factors (payment history, utilization, age,
  inquiries, collections) as facts and general education, never a
  prediction. January next steps explain **Credalti Complete**, the fee
  after mailing and the client's right to dispute errors directly at no cost.
  Let the client identify any errors. The footer explains that results vary
  and that the review is educational, for Texas residents.
- **Scores.** The reading of a /live upload drops the scores (step 4); the
  per-bureau numbers are kept apart in `live_reviews.scores` only for this
  snapshot, and deleted with the review.
- **Open PDF view**: `/auditoria/<audit id>` for the team (read through the
  member's own connection; it does not count as opened). «Print or save as
  PDF» uses the browser.
- **Send Audit to Lead**:
  - **Email** only when they left an email AND gave the messages consent on
    /live ("…by email if I gave one, about my credit report review"), they did
    not opt out, and email is set up on the server (`EMAIL_API_KEY`,
    `EMAIL_FROM`, `UNSUBSCRIBE_SECRET`, `NEXT_PUBLIC_COMPANY_ADDRESS`). It goes
    from the server (`src/lib/integrations/email.ts`) with the legal footer and
    a lead unsubscribe link (`/auditoria/baja`, signed with
    `UNSUBSCRIBE_SECRET`: one tap records an opt-out of their number, like
    BAJA). A client's audit email uses the clients' `/baja` link and their
    notification settings.
  - **WhatsApp**: the exact message is copied and a `wa.me` link opens
    WhatsApp with it; the teammate sends it themselves. The app sends nothing
    by WhatsApp here, and **never SMS**. An opt-out blocks both channels.
  - Each send makes a **new private link** `/auditoria/<token>` (only its
    SHA-256 is kept) valid **14 days**; the earlier one stops working. The
    lead's page has «Get started» (their invitation, Complete preselected).
- **Timeline**: "Audit generated", "Audit sent (email)", "Audit sent
  (WhatsApp copied)", "Audit opened" (`lead_audit_events`, no credit data) on
  the review, in the lead's History in the Lead Manager, and in a client's
  "Who did what".
- **Retention**: a lead's audits go with their review (content and link
  deleted; the bare record kept).
- **Demo**: «Generate» builds the audit from the sample report, «Open PDF
  view» shows it (`/auditoria/demo-…`), and «Send» shows the exact email
  (subject and body) and WhatsApp message with "Demo: nothing is sent"; the
  timeline fills in this browser.

## Step 5 in the Lead Manager: the funnel's stages

Every funnel lead carries a line beside its pipeline stage: **New → Reviewing
report → Video sent → Watched → Started signup → Signed** (facts, never
chosen; `src/lib/live/stages.ts`), with where it came from (Webinar ·
WhatsApp · CREDIT · webinar-nov). The row shows "Live · Video sent"; the
conversation shows the steps and, for a reviewer, a link to the review.

## For the Webinars section (migration 0044)

**Connected**: `src/lib/live/webinarSource.ts` is the Webinars section's
`LiveFunnelSource` (reports uploaded, videos sent and watched, «Get started»,
by lead id; `docs/WEBINARS.md`, «How the live funnel plugs in»).

The funnel's facts by campaign and keyword are in `live_leads` (`tag`,
`keyword`, `campaign`, `src`, `platform`, and the stage dates), with
`leads.signed_at`. To count:

```ts
import { countFunnelStages, countFunnelByCampaign } from "@/lib/live/stages"; // pure
import { countFunnelForCampaign, loadFunnelRows } from "@/lib/live/server";  // server

await countFunnelForCampaign(db, "webinar-nov");
// → { total, new, reviewing, video_sent, watched, started, signed }  (each: reached that stage or further)
countFunnelByCampaign(await loadFunnelRows(db)); // Map<campaign, counts>
```

Campaigns are stored lowercase (`cleanCampaign`), keywords uppercase. A
webinar can name its campaign tag and keyword; the link to share is
`{APP_URL}/live?src=webinar&c=<campaign>` and the WhatsApp keyword
`WORD=<campaign>` in `LIVE_KEYWORDS`. If 0044 changes `leads_source_check`, it
must keep `'live'`.

## Retention

- A report (its files, its reading and its overview) and its video are
  **deleted 30 days after the upload** if the person did not sign up
  (`/api/cron/live`, hourly, `docs/n8n.md` Workflow 13, heartbeat "live",
  required in Launch readiness). The bare record stays (no credit data) for
  the funnel's counts.
- Signed: it waits for «Import as the first report» (at most 60 more days),
  and the funnel's copy goes as soon as it is imported.
- «Delete now (if they ask)» on the review deletes it at once.
- Upload tokens expire after 24 hours. Video and Lead Audit links after 14 days.
- A lead's Lead Audits are deleted with their review (migration 0051).

## Security and privacy

- Row level security: reviews, files and videos for administrators and
  specialists only; the funnel facts as the lead itself (an administrator,
  sales theirs and nobody's); a client, a partner and anon read nothing. Only
  the server writes. Both buckets are private; the person gets a 1-hour signed
  link to their video from the server, never the bucket.
- Only the SHA-256 of an upload token and of a video link is stored.
- The records of replies and SMS opt-outs cannot be rewritten; facts only move
  forward (the database's guards).
- Secrets (`LIVE_FUNNEL_WEBHOOK_SECRET`, Twilio's token) are never shown on any
  screen; the review screen shows only the keywords and whether SMS is on.

## For the owner

1. Apply migration 0043 (or the whole `supabase/setup.sql` on a new project).
2. Add n8n Workflow 13: `POST {APP_URL}/api/cron/live` every hour.
3. Optional: set `LIVE_KEYWORDS` (e.g. `CREDIT,CREDITO,WEBINAR,INFO=ig-nov`).
4. Get `credalti_video_revision` approved in Meta (en_US and es_MX; words in
   `src/lib/live/templates.ts`) and add it to `WHATSAPP_APPROVED_TEMPLATES`, so
   a video can go after the 24 hours.
5. Comments: set `LIVE_FUNNEL_WEBHOOK_SECRET` and build the HighLevel or
   ManyChat automation above with a neutral word (INFO or LINK).
6. SMS: leave `SMS_FUNNEL_ENABLED` empty unless the attorney confirms and an
   A2P 10DLC campaign is approved.
7. Before the first webinar: send CREDIT to the number yourself, fill `/live`
   with your own report, record and send yourself a video, open it on a phone.

## For the attorney

1. The keyword reply answers a person who wrote first, with an AI-labelled
   message and a link, including in quiet hours when they just wrote. Is that
   consistent with the TCPA, the TSR and Tex. Bus. & Com. Code ch. 304?
2. The two consents on `/live` (messages; storing the report for 30 days, read
   by an AI vendor): enough as worded (`src/lib/live/copy.ts` CONSENT_TEXT)?
   PDFs carry the SSN and date of birth to the AI vendor (`docs/INTAKE.md` Q5).
3. A recorded video explaining a prospect's report before they sign: any CROA
   issue (no payment is asked; no promise is made; the person decides)?
4. SMS: the consent text, and whether texting prospects who texted us first is
   allowed for a credit services organization in Texas.

## Not done

- Meta's own private replies to comments (needs app review); HighLevel or
  ManyChat do it today.
- Texts other than the keyword (and STOP/START) received by SMS are not shown
  anywhere; the team works on WhatsApp.
- The recorder was checked in desktop Chrome; Safari's MediaRecorder writes MP4
  and was not tried. Trimming re-records in real time (up to 5 minutes).
- No live WhatsApp, Twilio, HighLevel, ManyChat or Claude call was made; all
  were tested with mocks.


## Archived wording for future review only

**Exclude this text from January sessions, recordings and messages.** The
historical comparison below is retained for a possible future release.
Counsel must review the terms and the team must follow the
[future DIY release procedure](SERVICE-OPTIONS.md#future-diy-release)
before using any comparison.

> With Complete, you're
> charged each month right after your letters are mailed; DIY is a simple
> monthly subscription.
