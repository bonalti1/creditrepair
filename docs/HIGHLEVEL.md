# HighLevel and the app

Marketing and the lead CRM run in **HighLevel** (the Credalti sub-account).
The app owns the person once sales starts working them. Two connections join
the two:

```
HighLevel form / ad / funnel ──(workflow: Custom Webhook)──▶ POST /api/webhooks/highlevel
                                                                 │  a prospect in /equipo, with its source
                                                                 ▼
                                                   sales invites from the prospect (one click)
                                                                 │
app records (agreement, documents, rounds, billing) ──▶ integration_outbox ──(cron)──▶ HighLevel Inbound Webhook
                                                                                        (moves the opportunity)
```

Code: `src/lib/highlevel/` (lead parsing, dedupe, assignment, stage events),
`src/lib/leads/server.ts` (creating or updating the prospect),
`src/app/api/webhooks/highlevel/route.ts`, `src/app/api/cron/highlevel/route.ts`.
Database: migration `0017_partners_highlevel.sql` (`prospects.source…`,
`integration_outbox`, `webhook_receipts`).

## Rules that do not bend

- **Keep sales in writing.** No HighLevel step may call the lead or book a
  call to sell. Require independent review of the full acquisition path,
  sales practices and payment timing. Written chat alone cannot establish
  which laws apply or authorize a charge.
- **Do not send SMS offers.** Carriers forbid credit-repair marketing by text
  message, and a blocked number takes the whole sub-account with it. No SMS
  campaign, no SMS step in a workflow, no "text us" button. Conversations
  happen on WhatsApp.
- **Never ask for a Social Security number or a date of birth** on a HighLevel
  form, and never map one into the webhook. The app drops such a field before
  reading anything else, logs only the field's name (an alert reaches
  `ERROR_WEBHOOK_URL`), and records only that name in `webhook_receipts`. Its
  value is never stored. The client gives identity data in their own app.
- **No outcome claims in HighLevel copy** (ads, forms, emails, WhatsApp
  templates). The same rules as the app: process, never results
  (`docs/BRAND.md`, `src/lib/compliance/guardrails.ts`). Run new copy through
  `npm run content:check` or ask a developer to.

## 1. In the app (once)

Set these on the server (Render → Environment) and redeploy:

| Variable | What |
| --- | --- |
| `HIGHLEVEL_WEBHOOK_SECRET` | A long random string (`openssl rand -hex 32`). HighLevel sends it with every lead. Without it the endpoint refuses everything (503). |
| `HIGHLEVEL_INBOUND_WEBHOOK_URL` | Use the dedicated HTTPS workflow URL from step 4. Missing or invalid destinations leave stages queued. General sales alerts never receive stage payloads. |
| `N8N_WEBHOOK_SECRET` | Already set for the other crons; the stage sync uses the same one. |
| `PARTNER_LANDING_URL` | Optional: a HighLevel funnel where partners' links land (`docs/PARTNERS.md`). |

`GET /api/health` (with the shared secret) shows whether the first two are set.

## 2. The lead form: consent text

Every HighLevel form that feeds the app must show this text beside an
**unchecked** checkbox that the person ticks themselves, and the workflow must
send the same text in `consentText` (step 3). A lead without it is refused
(422). Include the recorded checkbox timestamp in `consentAt` using an ISO 8601
date and time with its time zone. Map the actual form field in HighLevel.
A missing, invalid or future timestamp leaves the lead in the inbox without
permission for WhatsApp follow-up outside the reply window. The attorney
should review the wording before ads run.

> **Español:** Acepto que Credalti me contacte por WhatsApp sobre su servicio.
> Puedo pedir que dejen de escribirme cuando quiera. No me pidan aquí mi número
> de Seguro Social ni mi fecha de nacimiento.
>
> **English:** I agree that Credalti may contact me on WhatsApp about its
> service. I can ask them to stop writing to me at any time. Do not ask me here
> for my Social Security number or date of birth.

The form asks only: first name, last name, mobile phone (WhatsApp), email
(optional), state, and the goal (a dropdown: Comprar una casa / Comprar un auto
/ Mejores tarjetas / Mi crédito en general). Add two hidden custom fields if you
use partners: **Código de socio** (filled from the URL parameter `socio`) and,
if you like, the campaign name.

## 3. Workflow: hand each lead to the app

In the Credalti sub-account: **Automation → Workflows → Create Workflow → Start
from scratch**.

1. **Trigger:** *Form Submitted* (pick the lead form). Add one trigger per form,
   or use *Facebook Lead Form Submitted* for Meta instant forms.
2. **Action:** *Custom Webhook* (in the action list under webhooks; HighLevel
   lists it among its premium actions, which may be billed per run — check the
   sub-account's plan).
   - **Method:** `POST`
   - **URL:** `https://<your app>/api/webhooks/highlevel`
   - **Authorization:** none, and add a **header** instead:
     `x-credalti-secret` = the value of `HIGHLEVEL_WEBHOOK_SECRET`.
     (Alternatively choose *Bearer token* and paste the secret: the app
     accepts `Authorization: Bearer <secret>` too.)
   - **Content type:** `application/json`
   - **Raw body** (use the merge-field picker for each `{{…}}`; the custom field
     keys depend on how they were named in the sub-account):

```json
{
  "contactId": "{{contact.id}}",
  "firstName": "{{contact.first_name}}",
  "lastName": "{{contact.last_name}}",
  "phone": "{{contact.phone}}",
  "email": "{{contact.email}}",
  "state": "{{contact.state}}",
  "goal": "{{contact.meta}}",
  "consentText": "Acepto que Credalti me contacte por WhatsApp sobre su servicio. Puedo pedir que dejen de escribirme cuando quiera. No me pidan aquí mi número de Seguro Social ni mi fecha de nacimiento.",
  "consentAt": "<actual checkbox timestamp from this submission>",
  "campaign": "Formulario Casa propia",
  "utm": {
    "source": "{{contact.attribution_source.utm_source}}",
    "medium": "{{contact.attribution_source.utm_medium}}",
    "campaign": "{{contact.attribution_source.utm_campaign}}"
  },
  "assignedTo": "{{user.email}}",
  "partnerCode": "{{contact.codigo_de_socio}}"
}
```

   UNVERIFIED: the exact merge keys for the attribution (UTM) values and the
   assigned user. Pick them from the picker; the app ignores empty values.
   `assignedTo` may be the assigned user's email, name or their app handle; when
   it matches nobody active in sales, the next salesperson in turn gets the lead.
   The plain *Webhook* action (HighLevel's own contact payload, with
   `contact_id`, `first_name`, `phone` and `customData`) is also read, but the
   Custom Webhook body above is the one to use.
3. **Save, publish, and test** with *Test Webhook* (or submit the form with a
   test phone). The answer is `{"ok": true, "outcome": "created", "prospectId": "…", "salesperson": "ana"}`
   and the person appears in `/equipo` under **Llegaron solos esta semana** and
   in **Clientes**, with "HighLevel · <campaign>" under the name.

What the app does with a lead:

| Case | Result |
| --- | --- |
| Restricted state (Georgia) | Refused (422), with no prospect or waitlist entry |
| Unopened state | Waitlisted, with no sales invitation |
| Same HighLevel contact with a different phone | Refused (409). Verify both identifiers before resubmitting. Permission stays with the original number. |
| Same HighLevel contact and phone again | The prospect is updated (email, consent if missing); the first campaign stays, the new one is kept as `lastTouch` |
| Same phone, prospect open, less than 90 days old | Updated, not duplicated |
| Same phone, prospect older than 90 days | The old prospect is closed (`lost_at`) and a new one starts |
| Phone or contact already belongs to a client | Nothing new; the client's HighLevel contact id is linked |
| The exact same delivery twice (a retry) | The receipt and all intake changes commit together. Concurrent retries return the original result. |
| `ssn`, `dob`, `fecha_nacimiento`, `seguro_social`… anywhere | Dropped, name logged, value never stored |
| No consent text, no US phone, no state | 422 with the reasons |

An existing active owner keeps the lead. New leads go to the named salesperson,
then the partner's salesperson if available, then the next available sales rep
in rotation, with an administrator as fallback. Only accepted, active accounts
qualify. If no one qualifies the lead remains unassigned. The leads cron
rechecks unassigned leads and those with an inactive owner.

A fresh submission on a closed or stale unsigned lead puts that thread in
priority review. Its first touch and prior stage history remain intact.
A form submission never opens the WhatsApp reply window. Include a distinct
form submission identifier or the actual consent timestamp for a new request.
Keep the body unchanged when retrying an earlier submission.

Then the salesperson opens the person in `/equipo`, presses **Preparar su
invitación** (or **Invitar** on the home screen), and sends the usual message
(`src/lib/sales/invite.ts`). Check the state and permission first. Copying
the link only prepares a draft. Use the Control inbox for WhatsApp and follow
its reply window and approved templates. Confirm the actual send on the
invitation page to record "Invitado" for the HighLevel stage workflow.

### Trust: what is verified and what is assumed

- **Verified** (HighLevel help center, "Workflow Action – Custom webhook", as
  quoted in search results; the page itself could not be opened from the build
  environment): the Custom Webhook action sends custom headers and offers
  Bearer / API key / Basic authorization. The app checks the shared secret in
  `x-credalti-secret` or `Authorization: Bearer`, in constant time.
- **Unverified:** a signature from HighLevel on workflow webhooks. HighLevel
  signs Marketplace app webhooks (`X-GHL-Signature`, Ed25519; the older
  `X-WH-Signature`, RSA), but nothing found says the workflow action is signed,
  so none is checked. HighLevel does not offer fixed IP addresses to allow-list.
  If the secret leaks, change `HIGHLEVEL_WEBHOOK_SECRET` and the header in
  every workflow at the same time.
- Limits: 16 KB body, 120 requests a minute per address.

## 4. Workflow: stage changes back into HighLevel

The app sends one POST per stage a person reaches. Suggested pipeline
(**Opportunities → Pipelines → Create**, name it "Credalti"):

| # | Pipeline stage | Moved by | `stage` in the payload |
| --- | --- | --- | --- |
| 1 | Nuevo prospecto | HighLevel (form submitted) | — |
| 2 | Conversando por WhatsApp | Sales, in HighLevel | — |
| 3 | Invitado | the app | `invited` |
| 4 | Firmó acuerdo | the app | `agreement_signed` |
| 5 | Documentos completos | the app | `documents_complete` |
| 6 | Primera ronda enviada | the app | `first_round_mailed` |
| — | Canceló en su plazo (mark *Lost*) | the app | `cancelled_in_window` |
| — | En pausa por pago | the app | `paused_for_payment` |
| — | Terminó el servicio (mark *Lost*) | the app | `service_ended` |

The `stageLabel` in each payload is exactly the pipeline stage name above.

Steps:

1. **Automation → Workflows → Create Workflow**. **Trigger:** *Inbound Webhook*
   (a premium trigger). Copy its URL into `HIGHLEVEL_INBOUND_WEBHOOK_URL` and
   redeploy.
2. Schedule the sync, like the other crons: `POST https://<your app>/api/cron/highlevel`
   with the header `x-webhook-secret: <N8N_WEBHOOK_SECRET>`, every 15 to 60
   minutes (n8n *Schedule* → *HTTP Request*). Run it once by hand so HighLevel
   receives a first event, then in the trigger press **Fetch sample requests**
   and pick it as the mapping reference.
3. **Action:** *Find Contact* by `phone` (or by `contactId` when present), then
   *Create or Update Contact* with the phone if none is found.
4. **Action:** *If/Else* on `stage`, one branch per row of the table, each with
   *Create or Update Opportunity* in pipeline "Credalti" at that stage (status
   *Lost* for the two marked so). Optionally *Add Tag* `credalti:<stage>`.
5. **No SMS step** in any branch.

The payload (`src/lib/highlevel/stages.ts`, `stagePayload`):

```json
{
  "event": "credalti.stage_changed",
  "eventId": "+17135550140:agreement_signed",
  "contactId": "hlC0ntact123",
  "phone": "+17135550140",
  "stage": "agreement_signed",
  "stageLabel": "Firmó acuerdo",
  "occurredAt": "2026-11-22T15:04:05.000Z",
  "source": "credalti",
  "text": "Credalti · +17135550140 · Firmó acuerdo"
}
```

That is all it carries: the HighLevel contact id when known (`null`
otherwise), the phone, the stage, its date, and the event's id. **No name, no
email, nothing from the credit file (no report, items, scores, letters), no
amounts.** The database refuses any other key (`integration_outbox_guard`), and
a test checks every demo client's events. `text` is a short label for the dedicated pipeline workflow. `eventId` is the same for a repeat, so a workflow may ignore one it
has seen.

Delivery: each event is queued once (`integration_outbox.dedupe_key`), claimed
before it is sent so two runs never both send it, and retried after 5, 10, 20…
minutes (at most 12 hours apart) up to 8 times, then left on record as given
up. Only stages reached in the last 14 days are queued, so turning the sync on
does not replay a client's history; where the records keep no date
(documents complete, paused for payment) the event is dated when the sync
noticed it.

## 5. Class reminders on WhatsApp, sent from HighLevel

Credalti's WhatsApp number is connected inside the HighLevel sub-account, and
the team already sends from there. So the class reminders go **through
HighLevel**. The app decides everything:
- who ticked the reminders box;
- which reminder is due (1 week, 1 day, 1 hour, "we're live", the replay, the two follow-ups);
- quiet hours (9 p.m. to 8 a.m. Texas);
- STOP / BAJA;
- each reminder once.

Then it hands HighLevel one message at a time. HighLevel only sends it.
Code: `src/lib/webinars/highlevelWhatsApp.ts`.

```
app (every 10 min) ──POST one reminder──▶ HighLevel workflow "Credalti · class reminders" (Inbound Webhook)
                                           → find or create the contact by phone
                                           → send the WhatsApp template named in "template"
WhatsApp reply STOP / BAJA ──▶ HighLevel workflow "Credalti · STOP" ──▶ POST /api/webhooks/highlevel/optout
```

**No text messages (SMS).** Carriers' A2P review lists credit repair as a
rejected business type, so texts stay off (`TEXT_REMINDERS_ON = false` in
`src/lib/webinars/room/door.ts`; the registration form shows no text box).

### 5a. The templates (once, in HighLevel)

In HighLevel, go to the WhatsApp settings of the Credalti sub-account, then
Templates. Submit the seven templates in `docs/WEBINARS.md`
(`credalti_webinar_semana`, `credalti_webinar_manana`,
`credalti_webinar_una_hora`, `credalti_webinar_en_vivo`,
`credalti_webinar_repeticion`, `credalti_webinar_seguimiento_2`,
`credalti_webinar_seguimiento_5`). Rules for each:
- Category **Utility**.
- Submit it in Spanish and in English.
- Use the same name and the same words as the doc, with `{{1}}`…`{{4}}` in place.

Meta approves each one. Then list the approved names, comma-separated, in
Render under `WHATSAPP_APPROVED_TEMPLATES`. A reminder whose template is not
listed does not go on WhatsApp; it goes by email if the person gave one.

### 5b. Workflow "Credalti · class reminders"

1. **Automation → Workflows → Create Workflow.** **Trigger:** *Inbound
   Webhook*. Copy its URL into Render under `HIGHLEVEL_WHATSAPP_WEBHOOK_URL`
   and redeploy.
2. Run one test reminder to a made-up contact, so HighLevel receives a first
   request. Then press **Fetch sample requests** in the trigger and pick it.
3. **Action:** *Create or Update Contact*:
   - Phone = `phone`.
   - First name = `firstName`.
   - Language = `language`, if you keep that field.
4. **Action:** *If/Else* on `template`, one branch per template name. Each
   branch sends **WhatsApp → that template**, in the language given by
   `language` (`es` or `en`), with variables 1–4 = `var1`…`var4`.
5. **No SMS step, no call step, no other message.** Nothing else in this
   workflow writes to the person.

What the app sends (one reminder per request; made-up values):

```json
{
  "event": "webinar_reminder",
  "dedupeKey": "webinar:6b0e…:hour",
  "kind": "hour",
  "template": "credalti_webinar_una_hora",
  "language": "es",
  "mode": "template",
  "phone": "+18325550177",
  "firstName": "Marisol",
  "var1": "Marisol",
  "var2": "Preguntas de crédito, en vivo",
  "var3": "7:00 p. m. (hora de Texas)",
  "var4": "https://credalti.com/webinar/credito-en-vivo/sala?r=reg.6b0e….k3Jx…",
  "message": "Hola Marisol, tu clase en vivo … empieza en una hora …"
}
```

- **No credit data.** It carries no credit data, no email and no last name.
- **Room classes get a personal link.** For a class in Credalti's room, the
  link before and during the class is the person's own way in. The door then
  says "Continue as Marisol (•••• 0177)", and the link holds a signed pass,
  never the phone.
- **`mode`.** It is `text` only inside 24 hours of the person's last WhatsApp
  message; sending the template then is still fine. `message` is the same
  words, filled in, for a plain message in that case.
- **Repeats.** `dedupeKey` is the same if a request is ever repeated, so the
  workflow may ignore one it has seen.
- **What the app records.** A 2xx answer means HighLevel accepted the
  reminder. The app records it as sent with `provider_ref = highlevel`.
  Whether WhatsApp delivered it shows in HighLevel's conversation.
- **Which route is used.** When `HIGHLEVEL_WHATSAPP_WEBHOOK_URL` is set, the
  class reminders always go this way, even if Meta's own keys are set. When
  it is empty, they go through Meta directly (as before), or by email.

### 5c. Workflow "Credalti · STOP"

1. Use the **Customer Replied** trigger on WhatsApp. Forward replies so Credalti
   can recognize English and Spanish keywords.
2. **Action:** *Custom Webhook*:
   - Method `POST` to `https://<your app>/api/webhooks/highlevel/optout`.
   - Header `x-credalti-secret` = `HIGHLEVEL_WEBHOOK_SECRET` (the same
     secret as the lead workflow).
   - Body:

```json
{ "phone": "{{contact.phone}}", "message": "{{message.body}}" }
```

To enable START or ALTA, map the provider's original message identifier to
`messageId` and its original send time to `sentAt` (ISO 8601 with time zone).
Never use the workflow run time. The app accepts STOP with the two fields
above. It ignores START without an ID and a timestamp from the last 24 hours.
A replay cannot undo a newer STOP. These fields are also useful for STOP.

STOP, BAJA and PARAR stop reminders. ALTA or START can restore them with the original message ID and time
(`src/lib/autopilot/optout.ts`). "Stop by tomorrow" changes nothing. The app
records the keyword for that number (`message_opt_outs`), and the next run
sends that number nothing more. The answer is
`{"ok": true, "recorded": true, "kind": "opt_out"}`. The message itself is
never stored. Keep HighLevel's own DND on as well: the person is then stopped
in both places.

### 5d. Trust: what is verified and what is assumed

- **Verified in tests (Level A, made-up people, nothing sent anywhere):**
  - the payload above;
  - one reminder per run, once;
  - the personal room link holds no phone;
  - BAJA from HighLevel stops the next reminder;
  - a wrong secret is refused.
- **Unverified until the first real test (Level B):** exactly how HighLevel's
  merge-field picker names the webhook's fields (usually
  `{{inboundWebhookRequest.var1}}`), and that its WhatsApp action fills a
  template's variables from them. Test with a teammate's own number before
  the first class.
- **Costs** (from the setup research, December 2026; confirm in HighLevel):
  - HighLevel's WhatsApp add-on is about $10 a month.
  - A Utility template costs about $0.0034 a message.
  - *Inbound Webhook* and *Custom Webhook* are premium workflow steps that
    HighLevel may bill per run.

## Questions for the attorney

- The consent text above, for contact on WhatsApp (TCPA and the Texas
  telemarketing rules), and whether it must be stored with more (IP, page).
- Confirm that a chat-only sale keeps the business outside the Telemarketing
  Sales Rule, and that HighLevel's own auto-replies are not "telemarketing".
- Whether a partner's referral fee on a lead that HighLevel captured raises the
  issues listed in `docs/PARTNERS.md`.
