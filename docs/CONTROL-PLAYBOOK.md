# Credalti Complete | The team playbook

Use this for the January pilot. The business owns sales, service, approvals and customer records. Offer **Complete** in English and Spanish in the approved service area. Keep DIY internal. Before inviting anyone, pass the [release checks](RELEASE-CHECKS.md) and the [business launch checklist](GO-LIVE.md).

[Control in English](review/control-en.png) · [Control en español](review/control-es.png) · [Today on a phone](review/today-en.png) · [Live & webinars](review/live-operations.png)

## Who does what

| Shift | On screen | At handoff |
| --- | --- | --- |
| Credit lead and host | Specialist. Teach with fictional examples, record private reviews in `/equipo/revisiones` and review assigned Complete cases. | Leave the exact document, client decision or bureau response needed next. Flag any questionable item for human review. |
| Event producer | Run sound, moderation, the backup stream and incident notes. An authorized business administrator handles publishing, connections, staffing, budgets and billing. | Read back the counts of failed joins, unassigned leads, waiting chats, unassigned signed cases and overdue work. Name a person to clear each queue. |
| Sales lead and trainer | Sales. Staff the inbox, claim eligible webinar tasks, confirm invitations and coach new reps. | Leave one owner and one next action for every open inquiry. Flag unresolved complaints and billing questions to an administrator. |
| Software consultant | Review trends, advise on staffing and debug with synthetic examples. | The administrator can share an aggregate report. No customer login or permanent staff role is needed. |

Confirm the producer’s responsibilities with the business. Administrator access includes money and staff management. Keep it with an approved business operator. Use individual logins. The sales lead can train, interview and recommend hires while an administrator controls invitations and access.

## Start and finish every shift

1. Open **Control → Today** at `/equipo/control?vista=hoy`. Refresh, read any missing-data warning and work **Overdue** first. Check **Sales & classes** and **Case work** separately. Assign any lead or signed case with no owner. Open the oldest waiting conversation and any request for a person before starting outreach.
2. Open **Live & webinars** at `/equipo/control?vista=live`. Review class capacity, failed joins, active claims and the staffing estimate. The administrator checks connections and scheduled jobs. “Activity seen” records a recent signal. For example, the provider can accept an event without moving the opportunity or delivering the message. Confirm the result in the receiving system. A dash means evidence is missing.
3. Use `/equipo/alertas` to test phone alerts while signed in. Notifications are best effort. Keep a person in the queue during a live and check the dashboard at each handoff.
4. At close, refresh again. Compare the starting and ending backlog. Record owner, next action and due time for each exception. Carry unresolved customer issues into the next staffed shift. Keep private information inside the approved system.

![Live session planning and connection checks in the local demo](review/live-operations.png)

## From an ad to a case

| Step | Operator action | Evidence to check |
| --- | --- | --- |
| 1. Create | In **Control → Draft an ad**, prepare a bilingual educational example. Review the text, video, captions, actual attachment and destination in Content and Video Studio. Use a unique campaign tag and class link. | A human checks platform eligibility, disclosures, Complete-only language and approvals. Avoid score promises, guaranteed removals and personal details. Buying ads is manual. |
| 2. Capture | A tagged form enters via HighLevel. A webinar visitor can request a private review. Direct WhatsApp keywords and connected social workflows can also start the conversation. | Find one lead in `/equipo/leads?prioridad=1` with source, contact permission, state, language and owner. A registration alone gives no sales permission. |
| 3. Respond | The sales lead checks the existing thread and permissions, answers in writing and escalates requests for a human, complaints and sensitive questions. Start with lead autopilot off. | A current owner keeps the lead. Otherwise use the named rep, partner rep, active sales rotation, then an eligible administrator. Check unassigned work if no one qualifies. Pending invitations receive no work. |
| 4. Review privately | The applicant uses the secure form. The credit lead checks the original against Alti’s draft, explains potential errors privately and gives the applicant the choice to proceed. | A copied link is a draft. Check the actual send before confirming an invitation. Never share a report in a live, a public comment, a prompt for ad copy or a team chat. |
| 5. Enroll | The client reviews the written terms and notices, signs and retains a copy. Respect the cancellation period and any service hold. | Confirm the signed case has an active specialist. Assignment rotation starts off. Enable it only after the specialist accepts and the administrator verifies a test assignment. Until then check unassigned cases each shift. |
| 6. Fulfill | Check the latest ID, address evidence and original report. Use the manual import queue until a partner connection is proven. The client identifies suspected inaccuracies. Staff verify each item, prepare the letters and check attachments. | Identity review must cover the current upload. A mail order can still be pending. Confirm actual posting and any additional eligibility checks before notices, due dates or billing. Reconcile ambiguous orders before retrying. |
| 7. Close the loop | Link each dated bureau response to the right letter and account. Review updated evidence and remaining issues with the client. Record completion, cancellation or the next decision. | Compare payment eligibility, receipts and reversals to the same agreement. In `/equipo/anuncios`, compare spend with verified paying clients by acquisition date. Allow payment time to mature. Deduct service costs before calling a campaign profitable. |

## Run a social live

The producer starts the broadcast on the chosen social platform. Pin the event-specific review link, or use `/live` for a standalone session. Say “For a private review, use the link or message CREDIT on WhatsApp. Please keep personal details out of the chat.” A Spanish version is “Para una revisión privada, usa el enlace o envía CRÉDITO por WhatsApp. No compartas datos personales en el chat.”

* **Direct messages.** Test the actual Meta WhatsApp number with CREDIT, CREDITO or WEBINAR. Confirm a single response from the labeled assistant, the private link and the correct lead. Keep a person monitoring handoffs.
* **Public comments.** The social platform or a connected workflow such as HighLevel or ManyChat must handle the comment and private reply. An anonymous comment cannot supply a phone number or consent. Use the [live funnel setup](LIVE-FUNNEL.md) for the authenticated `/api/webhooks/live` handoff. Send a stable event ID, state and the recorded affirmative consent text and original timestamp when requesting permission. Replay once to verify deduplication.
* **If automation fails**, stop the affected workflow. Keep the reviewed private link available while staff handle the existing queue. Never copy public usernames into a marketing list.

## Run a hosted webinar

| Time | Producer and host | Sales |
| --- | --- | --- |
| A day ahead | Administrator publishes `/webinar/<slug>`. Check Texas time, both languages, campaign, access instructions and backup link. Confirm the Daily plan, working camera and microphone, moderator and backup. Disable recording unless the business has approved consent and retention procedures. | Register from a test phone, check separate permissions and the correct reminder. Forecast workload and arrange coverage. |
| 30 minutes before | The lobby opens at `/webinar/<slug>/sala`. Join the studio on the host device, confirm actual staff presence, then start. On a second device test sound, picture, screen share, chat, mobile data and reconnect. A recording request needs a separate file check. | Watch `/equipo/webinars?vista=seguimiento` for missing setup, failed joins and entry counts. Test the pinned link. |
| During | Teach with a synthetic report. Share `/webinar/<slug>/empezar?p=facebook` using the appropriate platform parameter. The link carries class attribution to the private review. Pause the pitch if access or staffing fails. | Compare registration, unique entry and receiving media. A matched registration reaches attended after five measured minutes of playback. Signals arrive about every 30 seconds. Gaps over 90 seconds receive no credit. |
| At scheduled end | Check attendance separately for an external stream. Confirm any replay is safe to distribute. Compare registrations, entries, media and unresolved failures. | Claim eligible walk-ins. Recheck the conversation and STOP before opening WhatsApp. Send only authorized class material, up to three class messages. Log the manual send, release the task or close without sending. Claims can be taken over after an hour. Eligibility ends seven days after the scheduled start. |
| Next business day | Reconcile pipeline changes, private reviews, signed assignments, failures and workload. | Coach from a synthetic example of the biggest problem. Follow up only under current permission. |

**If the room fails**, keep the producer on a second device. Pause new invitations and recording, preserve the time and affected counts, move to a rehearsed approved backup link or reschedule. Verify the new link on a phone before sharing it. Check [Webinars](WEBINARS.md) for queue limits and provider-specific steps.

## Prove each connection before the pilot

Use isolated staging, synthetic records and authorized test inboxes. Keep live customer workflows, ad spending, mail and billing paused. Store settings only in the host’s secret manager. Check the protected launch screen at `/equipo/lanzamiento?vista=salud`. A public health response proves the web app answered.

| Connection | Setup | Passing rehearsal |
| --- | --- | --- |
| HighLevel → Credalti | Configure the [HighLevel form workflow](HIGHLEVEL.md) to POST to `/api/webhooks/highlevel`. Use `x-credalti-secret` with `HIGHLEVEL_WEBHOOK_SECRET`. Supply contact and submission identifiers, phone, source, state, checkbox text and the original ISO `consentAt`. | Submit the same test delivery twice. Find one attributed lead and one owner. Test missing consent, closed geography and a conflicting contact. Check that none creates unauthorized outreach. |
| Credalti → HighLevel | Point `HIGHLEVEL_INBOUND_WEBHOOK_URL` to the dedicated HTTPS stage workflow. Schedule authenticated POST to `/api/cron/highlevel`, initially every 15 minutes. Deduplicate by event ID and match the right opportunity. | Move a test lead through invitation and signature. Open the opportunity in HighLevel and read back the changed stages. Check overdue and exhausted retries. Each run takes up to 50 pending events. A backlog requires attention before adding traffic. |
| Class reminders | Use the separate `HIGHLEVEL_WHATSAPP_WEBHOOK_URL` with approved templates, or configure the supported direct WhatsApp or email route. Schedule `/api/cron/webinars` every 10 minutes. The jobs use `x-webhook-secret` and `N8N_WEBHOOK_SECRET`. | Receive one correct reminder at the test destination. Confirm language, class and link. Check failures and ambiguous sends with the provider before resending. The worker attempts up to four simultaneous deliveries per run. No SMS promotion. |
| Suppression | Connect HighLevel WhatsApp replies to `/api/webhooks/highlevel/optout` with the same HighLevel secret. Check direct Meta opt-outs separately if used. | STOP or BAJA suppresses the account and phone and cancels queued messages. Check both systems. Replay an older START with its original `messageId` and `sentAt`. Suppression must remain. |
| Hosted video | Configure the public HTTPS app URL, `DAILY_API_KEY` and `UNSUBSCRIBE_SECRET`. Inspect the room and presence in Daily. | Verify remote media, attendance, rejoin, denied entry, provider outage, backup, and any consented recording. A minted pass cannot prove playback. |
| Internal delivery | Replace any direct notification relay to `/api/webhooks/n8n`. It returns HTTP 410 to authenticated callers. Keep the [scheduled jobs](n8n.md). | Follow a test through the queue to one recorded result. Simulate a failed reminder, payment and mail callback. Confirm the failure remains visible until reconciled. |

## Plan capacity and train the next rep

With no backlog, **30 inquiries × 5 minutes = 150 minutes**. Clearing them in an hour takes **three reps**. One rep can handle 12 in that hour at that pace. With one rep, secure two trained helpers or split the traffic. **Live & webinars → Staffing for the event** adds visible lead work and three minutes per open class request. Enter the actual people on duty. Measure real handling time and plan breaks and language coverage separately.

* Start with a private rehearsal, then a **20–30 attendee pilot** only after the business approves. This is a recommended audience size. The built-in room requests **200 total participants including staff**. A warning appears at 197 registrations or unique entries. Registration does not reserve a seat. Use a second class or a tested external stream before reaching the limit.
* Test shared networks. The public registration limit is 10 requests per minute per IP and the door allows 20. HighLevel and social lead webhooks allow 120 each per minute per caller per app process. Respect retry instructions on HTTP 429 and reuse the event ID. Check hosting and provider quotas separately.
* Local synthetic checks covered 2,101 leads across two active reps, 1,250 registration records and 1,300 room-entry requests including 50 rejoins. These exercise database logic in batches. Real audience capacity still needs an authorized end-to-end rehearsal with increasing arrival rates. At each step record entry success, time to first audio, failed joins, queue age, late reminders and backlog after an hour.
* After each shift, the sales lead compares demand with staffed time. If demand repeatedly outruns capacity, recommend a new rep. Use `/equipo/aprende`, shadowing and supervised practice with a repeat lead, an opt-out, a complaint and a signed handoff. The administrator invites an individual Sales account at `/equipo/equipo`. Verify the first assignment and review the first ten conversations before independent shifts. Use temporary trained coverage for a one-off surge.

## Decision after rehearsal

Record the test date, build, responsible operator, expected and actual result, supporting evidence and open issue for each row. Keep personal information out of the record. **Pause** for an unauthorized contact, duplicate invitation, unexplained payment, lost case assignment, broken video, missing evidence or unstaffed backlog. Reconcile the provider event, fix the cause and repeat the failed step before resuming.

The business administrator can use **Control → Live & webinars → Consultant report → Review contents → Download report**. Review the JSON before sharing. It contains aggregate workload, webinar counts, connection and job states. A sample export is labeled. The consultant can recommend changes from those counts and a synthetic reproduction of a problem. Share through the business’s approved channel only.
