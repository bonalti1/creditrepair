# Credalti Complete release checks

Start with the [team playbook](CONTROL-PLAYBOOK.md) for shift coverage, HighLevel checks, live sessions and the January pilot.

This change is for a staged Texas pilot. The public demo uses example records. A successful build, a working demo or a green public health response does not authorize enrollment. Keep customer communications, charges, outbound mail and scheduled jobs paused during migration and rehearsal. Use a separate staging database with synthetic customers.

## January sales rehearsal

Offer **Credalti Complete only**. The client identifies suspected errors and
the team prepares and mails the letters. Run this rehearsal in English and
Spanish with synthetic examples. Assign a named person to each shift before
opening intake. Pause a channel if the team cannot verify consent, receipt or
ownership of a lead.

![Credalti Control owner view with sample results](review/control-en.png)

1. **Check the offer.** Open `/precios`, `/registro`, a webinar, an invitation
   and a private video link with an old DIY selection. Confirm that all new
   offers lead to Complete and that `/equipo/planes` has no sales switch.
   Confirm existing signed agreements still show their original terms.
2. **Draft an ad in Control.** Use **Draft an ad** with a fictional topic
   such as “How to read the same account across three credit reports.”
   Check the label for AI or template origin. Review both languages,
   the disclosure, destination and script. Adding a DIY offer, a promise
   to delete an account or a guaranteed score should prevent handoff.
   Keep client details out of prompts. Confirm platform eligibility for
   the service and its destination before considering any paid campaign.
3. **Review each handoff.** Check the draft in Content and open the saved
   hook and script in Video Studio. Check the final attachment by eye.
   Re-review older videos, export again and renew affected approvals before
   scheduling. Reconcile ambiguous provider responses before retrying.
   Retire old mascot ads. The historical mechanic clip is a test fixture.
4. **Practice the conversation.** Open the priority inbox. Simulate a lead
   arriving twice from the same ad. Check the original source, a single
   lead record, an owner, language and consent. Verify handoff to a person
   for requests, billing or sensitive questions. Check that an opt-out
   stops outreach. Use the actual checkbox timestamp for HighLevel
   `consentAt`. Review historical records before proactive messaging.
5. **Verify automation separately.** Start with lead autopilot off. Review
   the prewritten answers, daily caps, delay, quiet hours and last successful
   lead job. In isolated testing, confirm that a request for a person,
   an answered thread and a duplicate delivery do not produce extra replies.
   Use an authorized test number and provider sandbox for delivery testing.
6. **Check the result.** Compare the invitation, signature, confirmed
   mailing, first eligible payment and any reversal with the underlying
   records. The Meta column follows leads acquired in the last seven days.
   New customers may pay later. The all-source follow-up count is a
   separate workload measure. A sample or configured account cannot prove
   that live generation, lead delivery or payment collection works.

<details>
<summary>Vista del administrador en español</summary>

![Panel de Credalti Control con datos de ejemplo](review/control-es.png)

El equipo revisa cada anuncio antes de publicarlo. En **Por atender**,
asigna un responsable y comprueba la autorización para contactar al
prospecto. Ante una solicitud de atención personal, pausa las respuestas
automáticas. Revisa las firmas y los pagos por separado.

</details>

## What to review

| Where | What to try | Expected result |
| --- | --- | --- |
| Home and `/registro` | Start in each language. Open the example, compare prices and ask for a person. | Guided signup, a separate monitoring cost and commission, and a clear demo or connection message. Only a configured contact method is available. |
| `/onboarding`, `/registro`, `/live` | Select a closed state and simulate failed storage. | The form keeps the entry and offers retry. Confirmation requires a saved entry. |
| `/acuerdo` and `/acuerdo/copia` | In the isolated demo, switch languages between acknowledgement and signature. Save a PDF, cancel, then reopen the copy. | The disclosures keep their first language. The signed contract retains its own language and completed notice. Both copies of the notice print. Cancellation explains independent monitoring renewal. |
| `/documentos` | Try a PDF as ID and a supported photo as proof of address. | Only supported identity images proceed. Credit reports have a separate intake path. Use synthetic files. |
| `/audit`, `/items`, `/asistente` | Compare bureaus, defer a decision, ask for help and return. | Differences prompt review. The customer decides what is inaccurate. A deferred item cannot generate a dispute by itself. |
| `/caso` and `/rounds` | Load the example, compare dates, then check a mixed delivery case in staging. | Estimates and confirmed receipt are distinguished. One delivered letter cannot establish receipt of every letter. |
| `/equipo/clientes`, `/equipo/enviar`, `/equipo/imprimir` | Review a batch, missing enclosure, incomplete submission and confirmed posting. | A request to mail stays pending. Missing proof blocks applicable charges. Only confirm office mail after the postal service has the complete batch. |
| `/equipo/leads` | Compare unassigned leads, replies awaiting staff and expired contact windows. | Review ownership and permission before responding. Preparing a WhatsApp link is separate from sending a message. |
| Partner portal | Check the progress preview and revoke sharing. | Optional progress stops. Basic referral status, limited name, contact dates and team assignment may remain visible to the original referrer. Exported materials use the public referral link. |
| `/equipo/negocio`, `/equipo/contabilidad`, `/equipo/anuncios` | Compare signups, graduation, collections and recorded costs. Test a campaign with clicks and zero payers. | Graduates are separate from churn. The 90-day contribution estimate is company-wide. Missing key costs suppress it. A campaign without verified payers cannot be a winner. |

## Deployment order

1. Review [the go-live checklist](GO-LIVE.md) and the protected `/equipo/lanzamiento` screen. Document the rollback owner, pause procedure and a tested restore of the database and private files. Keep the demo separate from customer accounts.
2. For an existing database, verify migration history, take a backup and apply only missing migrations in sequence. A database at 0051 needs **0052 through 0061** in order. At 0054, apply only **0055 through 0061**. Reserve `supabase/setup.sql` for a new empty project. Deploy the matching app build before resuming any job.
3. Reconcile prior records one case at a time. The migration intentionally makes no blanket finding about historical activity. Log who checked the original source, when they checked it and what evidence supports the decision.
4. Verify the authenticated readiness check and all relevant staff queues in staging. Exercise retries, duplicate callbacks, a client who cancels, a closed state, an unavailable report and opt-out. Compare charges, receipts, mail events and communications with the providers before enabling real activity.
5. If evidence is incomplete, keep affected work paused. If a rollout fails, preserve new events, reconcile any external side effects and restore the tested matching application and database versions under the recovery procedure. Never replay the queue blindly.

| Migration | Operational effect |
| --- | --- |
| [0052](../supabase/migrations/0052_mail_evidence.sql) | Adds live mailing evidence and posting checks. Cancels queued notices tied to identified simulated letters. Historical Lob IDs require review, including IDs from real mailings. Review in-flight charges and prior notifications separately. |
| [0053](../supabase/migrations/0053_apply_report.sql) | Commits the report, account changes and proof together. Older snapshots start unverified. Check the latest original against canonical records before clearing a hold. A sample report can never establish a real baseline. |
| [0054](../supabase/migrations/0054_partner_progress.sql) | Aligns response timing and progress, recalculates due dates on mailed rounds and retains sharing controls. Review any rounds that become due before restarting the scheduler. |
| [0055](../supabase/migrations/0055_enrollment_handoff.sql) | Check signed cases and confirm assignment coverage before enabling rotation. Review cancellations and resumptions. |
| [0056](../supabase/migrations/0056_contact_consent.sql) | Reconcile account and phone opt-outs. Prove that a stale START cannot undo STOP. Retire any direct n8n notification relay before resuming jobs. |
| [0057](../supabase/migrations/0057_lead_intake.sql) | Review sales handles, pending invitations, return visits and conflicting contacts. Verify HighLevel stages against the actual pipeline. |
| [0058](../supabase/migrations/0058_identity_upload_reviews.sql) | Recheck legacy identity decisions without upload dates. Match reviews to the current file. |
| [0059](../supabase/migrations/0059_webinar_operations.sql) | New classes default to recording off. Verify existing recording choices, guest re-entry, video signals, suppressed contacts and ownership of walk-in tasks. |
| [0060](../supabase/migrations/0060_ads_acquisition.sql) | Compare first-touch attribution, payments and reversals against the correct Complete agreement. |
| [0061](../supabase/migrations/0061_control_operations.sql) | Check the administrator’s aggregate connection and job states and role-specific unanswered partner notes. |

## Owner decisions before a pilot

- Keep Complete as the launch offer. Have counsel confirm the service area, business details, maximum term and cost, payment timing, dispute text, notices, privacy practices, processor contracts and retention. Run `npm run --silent agreement:review` privately for the current draft. See [agreement records](AGREEMENT.md).
- Use `MONITORING_PROVIDER=manual` with a named person reviewing uploads and overdue refreshes. IdentityIQ and SmartCredit automatic retrieval still require working partner integrations and validation. Confirm the actual renewal price and commission against the checkout.
- Verify live provider setup, proof of posting, a cancellation rehearsal, contact consent and billing reversals. Do not enable automated charges or sends based on simulated activity. A separate authorized provider test is required.
- Confirm a pilot size and stop conditions. Track time from intake to review, unanswered leads, confirmed mail, returns, overdue responses, disputes with evidence, cancellations, refunds and net cash. Stop if records disagree, an unauthorized contact occurs or payment precedes eligible work.
- Treat the starting ad rules as decision support. They require at least seven spend days, two verified paying clients and a cost no higher than $300 per payer. Reassess against actual contribution before raising spend. No automatic budget change is made.
- Publish authentic founder material with consent and captions via `src/lib/site/owner.ts`. Keep testimonials in the existing review and approval process. No claims about customer outcomes are needed for this release.
