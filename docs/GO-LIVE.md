# Go live: what the owner does, in order

Start with the [team playbook](CONTROL-PLAYBOOK.md) for shift coverage, HighLevel checks, live sessions and the January pilot.

**January enrollment is for Credalti Complete only.** The staff console
cannot enable DIY sales in this release. Existing signed agreements remain
in force.

Use this procedure to decide whether to enroll a limited first group.
Keep public acquisition, automatic mailing and real charges paused during
testing. The checklist records decisions. It cannot grant legal approval,
verify a vendor contract or turn on production services.

**The checklist, checked:** once the database is on, open
`/equipo/lanzamiento` («Listo para lanzar», administrators only). It shows how
many required items are ready, the next three things to do, what is blocked by
what, and a system health view, from the real settings (only "set" or "not
set", never a key), the database, the scheduled jobs' heartbeats and your own
ticks for what the software cannot know. See `docs/LAUNCH.md`.

**One rule about keys:** every key and password below goes into the hosting
settings (Render → your service → Environment), under the exact
name shown. Never paste a key into a chat or an email.

---

## Step 1 — Three messages to send today

### To the credit lead

> Quick question for the new project. Does Miami Credit have a partner or
> affiliate account with IdentityIQ (IDIQ)? If yes: who is your account manager
> there, and what do they pay you per signup? Can you ask whether IDIQ
> provides a synthetic three-bureau export and documentation for developers?
> Please keep personal credit reports and account details out of messages.

### To IdentityIQ's partner team

> Subject: Partner program inquiry — English and Spanish credit services company (Texas)
>
> Hello,
>
> We are launching Credalti, a credit services company for consumers in
> Texas, in English and Spanish. A client reads their own 3-bureau report in our web app
> and tells us which items are inaccurate; our staff then prepares and mails
> the dispute letters for them. We would like to refer our clients to
> IdentityIQ for credit monitoring and are deciding which of your programs fits.
>
> Could you help with the following?
>
> 1. Which program fits this model: Partner, Referral Partner, or another?
> 2. What do you pay per enrollment, is any of it recurring, and when is it paid?
> 3. What price and trial would our partner link carry?
> 4. May we run paid social ads (Meta, TikTok) that lead to enrollment through
>    our link? Are there wording or creative rules?
> 5. May we use the IdentityIQ name and logo in our app and ads, and under what rules?
> 6. How can our software read a member's 3-bureau report with their
>    permission: a partner API, a file export, or another approved method?
> 7. How can we confirm that a member's subscription is active?
> 8. Can a consumer enroll with an ITIN in place of a Social Security number?
> 9. Are enrollment and the member site available in Spanish?
> 10. What happens to our referral if the member cancels during the trial?
>
> Thank you,
> [name, company, phone]

### To the attorney

> Subject: Review before launch — full-service credit services company (Texas)
>
> We are preparing to launch Credalti, a Spanish-language credit services
> company. The client reviews their own credit report in our web app and tells
> us which items are inaccurate and why; our staff then prepares and mails the
> dispute letters for them, in the client's name. We charge a monthly service
> fee, and the client separately pays a credit monitoring company
> (IdentityIQ), which may pay us a referral commission. I am attaching our
> brief with the main questions. Since it was written, these came up and I
> would like to cover them in the same session:
>
> 1. **Name.** The name is now CREDALTI. A quick web search found no existing use of it. Is it safe to use?
> 2. **Commission.** We tell clients in writing that we earn a commission when
>    they subscribe to monitoring through our link. Is the wording sufficient,
>    and may we keep the commission now that we also charge a service fee?
> 3. **Salespeople.** A salesperson chats with the lead on WhatsApp, explains
>    the service and the plan, and sends a link. The client still decides in
>    the app which items are inaccurate. What may a salesperson say, and how
>    may we pay them (per signup, per active client)?
> 4. **Phone calls.** We have told salespeople to keep everything in writing.
>    Please review the full path from ads and referrals through inbound and
>    outbound calls, webinars and follow-up. Which channels and payment
>    arrangements are allowed? What records and waiting periods apply under
>    the Telemarketing Sales Rule and other federal and Texas requirements?
> 5. **AI assistant.** The assistant always says it is AI. Anything else you want disclosed?
> 6. **A related business** does traditional credit repair in Florida. How
>    should the two businesses be related, if at all?
> 7. **Texas registration and bond.** We expect to need them as a credit
>    services organization. Please confirm, and in whose name.
> 8. **The agreement and the fee (Credalti Complete).** What the service agreement must disclose,
>    the applicable right to cancel, when work may begin, and the conditions
>    and evidence required before any charge.
> 9. **Letters in the client's name.** Our staff prepares and mails them. What
>    must the client sign for that? (The letter packet asks this in detail.)
> 10. **Billing plans.** Please review each proposed fee, work milestone,
>    proof requirement, card authorization and ACH authorization in
>    `docs/BILLING.md`. Confirm in writing which plans, channels and English
>    and Spanish materials we may use. Please identify any features to
>    withhold or change before testing with real clients.

---

## Step 2 — Open the accounts

Open each one, then copy the values named in the last column into Render
(your service → Environment). Render redeploys by itself after you save.

| # | Account | What it is for | Variables to set in Render |
| --- | --- | --- | --- |
| 1 | **Render** | Hosting. Use a production service and domain separate from the demo. | (this is where the others go) |
| 2 | **Supabase** | Database and login. Create a project. Step by step: `docs/DATABASE.md` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (secret) |
| 3 | **A text-message provider** (Twilio, paid per message) connected in Supabase (Authentication → Providers → Phone). Supabase does not send texts itself | Login codes by text | set inside Supabase, not Render |
| 4 | **Anthropic** | Alti (the AI assistant), and letter wording | `ANTHROPIC_API_KEY` |
| 5 | **Lob** | Prints and mails the letters, first class or certified, and reports tracking | `LOB_API_KEY` (start with the test key), `LOB_WEBHOOK_SECRET` |
| 6 | **Meta for Developers + WhatsApp Business** | WhatsApp messages | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, and a word you invent for `WHATSAPP_WEBHOOK_VERIFY_TOKEN` |
| 7 | **n8n** | The hourly clock for rounds | a long random password you invent for `N8N_WEBHOOK_SECRET` |
| 8 | **Slack or n8n webhook** (optional) | Alerts | `ERROR_WEBHOOK_URL`, `SALES_WEBHOOK_URL` |
| 9 | **A merchant account that accepts credit repair**: NMI or Authorize.Net | Charges by card and bank account (ACH), refunds, returns and chargebacks (`docs/BILLING.md`) | `BILLING_GATEWAY` (`nmi` or `authorize_net`); NMI: `NMI_SECURITY_KEY` (secret), `NEXT_PUBLIC_NMI_TOKENIZATION_KEY`, `NMI_WEBHOOK_SIGNING_KEY`; Authorize.Net: `AUTHORIZE_NET_API_LOGIN_ID`, `AUTHORIZE_NET_TRANSACTION_KEY` (secret), `NEXT_PUBLIC_AUTHORIZE_NET_API_LOGIN_ID`, `NEXT_PUBLIC_AUTHORIZE_NET_CLIENT_KEY`, `AUTHORIZE_NET_SIGNATURE_KEY`, `AUTHORIZE_NET_ENV=production` |

Also set, with no account needed:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | Approved public HTTPS origin for client links, such as `https://app.credalti.com` |
| `NEXT_PUBLIC_SITE_URL` | Public HTTPS origin for the website if separate from the app |
| `NEXT_PUBLIC_WHATSAPP_NUMBER` | The sales WhatsApp number, digits only, with country code |
| `NEXT_PUBLIC_MONITORING_SIGNUP_URL` | The partner link from IdentityIQ (when you have it) |
| `NEXT_PUBLIC_MONITORING_PRICE` | The price on that link's checkout page, for example `$31.49` |
| `MONITORING_PROVIDER` | Set `manual` and assign a staff member to check **No new report** daily |
| `NEXT_PUBLIC_DIY_AGREEMENT_APPROVED_VERSION` | January enrollment does not require this setting. Reserve it for the exact attorney-approved DIY agreement in a future release. Setting this value alone cannot enable sales. |

### The service agreement

Full service needs a signed agreement before any work starts, and no client
can sign until this is done. The whole list, with every variable, what each
document is and the questions for the attorney, is in `docs/AGREEMENT.md`.
In short:

- [ ] The attorney reviews the agreement text (print `/acuerdo/copia`) and answers the questions in `docs/AGREEMENT.md`
- [ ] Texas registration number, the bond's surety, and your registered agent
- [ ] Decide the monthly fee and the estimated length
- [ ] Set the `NEXT_PUBLIC_COMPANY_…`, `NEXT_PUBLIC_PLAN_…` and `NEXT_PUBLIC_TX_…` variables listed there
- [ ] Only after the attorney approves: set `NEXT_PUBLIC_AGREEMENT_APPROVED_VERSION`

### Billing plans and payments

- [ ] Build only the plans reviewed for the chosen offer and sales channels in `/equipo/planes`. Keep charging paused during tests
- [ ] The attorney approves each plan version's contract text; record each approval in `/equipo/planes`, then offer the plan and pick the default. No client can sign until the plan they are offered is approved
- [ ] The attorney approves the card and the ACH authorizations; then set `NEXT_PUBLIC_PAYMENT_AUTHORIZATION_APPROVED_VERSION` and `NEXT_PUBLIC_ACH_AUTHORIZATION_APPROVED_VERSION`
- [ ] In the processor's portal, point webhooks at `https://<app>/api/billing/webhooks/nmi` (or `/authorize_net`)
- [ ] Check every UNVERIFIED item in `docs/BILLING.md` against the processor's sandbox: charge, decline, refund, void, an ACH return, a webhook
- [ ] Set the fee estimates `NEXT_PUBLIC_BILLING_FEE_*` from your merchant pricing
- [ ] Pay per delete and referral credits stay off unless the attorney approves them in writing
- [ ] Verify that only the approved Complete plan is offered to new customers. Check English and Spanish signup, invitations, private video pages, webinars and Alti. Test an old link containing `?option=diy` and confirm it leads to Complete.
- [ ] Confirm that `/equipo/planes` has no DIY launch control and that the DIY agreement is deferred in `/equipo/lanzamiento`. Keep `DIY_PUBLIC_RELEASE_ENABLED` set to `false` in `src/lib/service/diyLaunch.ts` for January.

A future DIY launch requires a reviewed code release, the original administrator
switch and approval of both the DIY agreement and plan. Follow the
[future release procedure](SERVICE-OPTIONS.md#future-diy-release).

## Step 3 — Three one-time setups and mail tracking

1. **Database.** Follow `docs/DATABASE.md`. Use `supabase/setup.sql` only on
   an empty project. For an existing installation, back up first and apply
   only pending migrations in order through the latest release.
   Check the ID-photo bucket, connect the SMS provider, put the
   keys in Render, and make yourself the first administrator
   (`supabase/first-admin.sql`). The moment the Supabase keys are set, the
   app stops being the demo: the console and the client app read and write the
   database. (The migrations are tested against a real Postgres on every test
   run, with the privacy rules applied: `src/lib/__tests__/db/`.)
2. **WhatsApp webhook.** In the Meta app, set the webhook address to
   `https://YOUR-APP/api/webhooks/whatsapp` and enter the same word you chose
   for `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Subscribe to "messages".
3. **Hourly clock.** In n8n, create a workflow with two steps: "Schedule
   Trigger" every hour, then "HTTP Request" — POST to
   `https://YOUR-APP/api/cron/rounds` with header `x-webhook-secret` set to
   your `N8N_WEBHOOK_SECRET`. Set an alert for HTTP failures. With
   `MONITORING_PROVIDER=manual`, the job leaves due rounds open for staff.
   In **No new report** (**Sin reporte nuevo**), check the source, date,
   bureaus and apparent removals against the original before saving an upload.
   Missing or demo configuration fails the check. See [Workflow 1](n8n.md).
4. **Mail tracking.** In the Lob dashboard, Webhooks → Create: address
   `https://YOUR-APP/api/webhooks/lob`, and select the letter events (the
   ordinary ones and the "certified" ones). Copy the webhook's secret into
   `LOB_WEBHOOK_SECRET`. Test the callback with a sandbox event. Verify
   receipt and signature handling separately from live proof of posting.

## Step 4 — Check it

### Domain and operational checks

- Confirm domain ownership and TLS for the website and app. Follow links
  from a test invitation and sign in on mobile. Check the public price,
  monitoring cost, phone number, privacy policy and cancellation instructions
  in English and Spanish. No customer link should land on a demo service.
- Public `GET /api/health` answers only whether the server responds. Use the
  protected check from a trusted monitor with `x-webhook-secret` supplied by
  its secret store. Verify that the response contains `checks`, `blocking`
  and `readyForCustomers`. A missing or wrong secret gives only the public
  response. Check the JSON fields even if HTTP status is 200.
- Set up the five required jobs in [n8n](n8n.md). Verify a recent successful
  heartbeat for each under `/equipo/lanzamiento?vista=salud`. Route a test
  alert to the person on duty. Agree how to pause enrollments, mail and
  payments if an integration fails. The domain check can be marked complete
  while other items still block the pilot.

### Recovery drill

- Document the backup schedule, retention, acceptable data loss, recovery
  time target, responsible person and alternate. Check private object storage
  separately. A database backup may include only the references to ID files.
- In an isolated test environment with outbound jobs, mail and billing
  disabled, restore a synthetic case from backup. Verify its agreement,
  report, letter history, ledger and private document. Confirm that another
  test client cannot see that document. Record the restore date, measured
  recovery time and any gaps. Resolve gaps and repeat before sign-off.
- Keep approved recovery records in a restricted location. Checklist notes
  should contain only a date, reviewer and reference. Never include client
  information, keys, documents or download links.

### Report review coverage

- Assign a daily reviewer and a backup to **No new report**. Verify the
  reviewer's assigned cases and escalation path. Record who covers absences.
- Use synthetic data in an isolated database to rehearse the staff upload.
  A missing bureau, blank section, sample source or older snapshot must
  leave the previous report, item outcomes and open round unchanged. Check
  a complete newer report against the original before accepting any removal.
- Migration `0053_apply_report.sql` leaves older snapshots unverified.
  Hold any case whose latest report has `reconciled=false`. A designated
  reviewer must compare the original report, source, date and bureau
  coverage against the saved snapshot, normalized items, changes and
  results. Record the reviewer, date and evidence reference. Only an
  explicit reviewed correction for that individual case may clear the
  hold. If evidence is missing, obtain the original or a verified new
  report and escalate for reconciliation. Never bulk backfill this flag.
- If an installation previously used a sample provider, quarantine affected
  cases for review. Reconcile the source report, round status, evidence,
  client messages and any charges. Do not relabel demo data as real.
  Keep those cases paused until corrected and reviewed.

### Full rehearsal

Use a separate staging project, approved test accounts, synthetic documents
and sandbox payments. Keep production recipients and payment methods out.

- [ ] Sign in as admin, invite a second test account, and check both languages.
- [ ] Verify the displayed offer, plan, monitoring disclosure, total cost and
      agreement match the reviewed versions. Record a cancellation and
      confirm work is blocked. Test an eligible case separately.
- [ ] Verify both identity documents and a reviewed report. Confirm that the
      client's own answers determine what is disputed. Review a letter draft
      and its address, recipient, attachments and approved wording.
- [ ] Confirm that a test key cannot post a letter or produce billable work.
      Use a sandbox or local fixture to rehearse tracking and a returned letter.
- [ ] Check a sandbox decline, refund, ACH return, duplicate callback, opt-out
      and failed job. Verify that each reaches the right team member and
      creates no duplicate reminder or charge.

## Step 5 — Before the first real letter

- [ ] Record counsel's approval of the current letter versions in
      `/equipo/cartas`. Leave `LETTERS_ALLOW_UNAPPROVED` unset. Verify
      each bureau and creditor address with current sources.
- [ ] Verify the integration details marked `UNVERIFIED` in the mail and
      signature modules against current vendor documentation. Review
      simulated or historical Lob records individually before reopening
      cases. An old provider ID alone does not prove a letter was posted.
- [ ] After the rehearsal and explicit owner approval, use the live Lob
      key and webhook secret for a controlled mail test to the owner's
      address. Use harmless test content for each intended mail class.
      Budget for postage. Keep automatic sending off and do not use a real
      client dispute. Verify posting, tracking and receipt independently.
- [ ] A submission is pending until a verified posting event. For office
      mail, record confirmation only after actual posting. Investigate any
      discrepancy before authorizing client mail or related charges.

### Limited pilot

1. The owner confirms dated counsel review for the selected state, offer,
   language, acquisition channels, cancellation procedure, source access,
   disclosures and billing triggers. Check registration, bond and processor
   acceptance. Keep unreviewed plans, channels and states off.
2. Record a small enrollment cap, reviewer, backup, review date and pause
   procedure. Mark the pilot item only after this review. Recheck
   `/equipo/lanzamiento` and the protected health response. Resolve all
   required blockers before accepting a real client.
3. Review each pilot file before its first mailing and charge. Reconcile
   fees to signed terms, actual service and supporting records. Pause the
   affected process on any missing consent, unexplained removal, incorrect
   letter, missed cancellation, duplicate charge or failed reconciliation.
   Investigate, correct and retest before resuming.
4. Review the first cohort's waiting time, incomplete reports, returned
   mail, support requests, cancellations, refunds and net collected amount
   before increasing the cap. Revisit approvals after material changes.

## What is still waiting on other people

| Waiting on | Unlocks |
| --- | --- |
| IdentityIQ: a sample report or partner documentation | Automatic report pulls require a verified integration. Use reviewed staff uploads until then. |
| IdentityIQ: partner link and price | The subscribe button and naming IdentityIQ in the app |
| IdentityIQ: paid-ads permission | Any ad spend |
| Attorney | Launch itself; Texas registration and bond; the service agreement text (`docs/AGREEMENT.md`); approval of the letters in `/equipo/cartas` (`docs/LETTERS-EDITOR.md`), without which no round is mailed; each plan version, the card and ACH authorizations, pay per delete and referral credits (`docs/BILLING.md`) |
| A merchant account (NMI or Authorize.Net) | Real charges; until then nothing is charged |
| You: Alti's voice, new ads with Alti and Alti | Brand polish on ads |
