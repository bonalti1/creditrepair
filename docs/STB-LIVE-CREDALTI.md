# Credalti inside STB Live: design (draft for the owner's approval)

Status: **DESIGN ONLY. Nothing here is built.** Decisions S-2 to S-5 made by the owner on 2026-12-05 (§7). Date: 2026-12-05. Companion to `docs/WEBINAR-PLAN.md`.
STB Live's side of the contract already exists, drafted and hidden: `docs/integrations/CREDALTI-CONTRACT.md` in
`bonalti1/stb-live` (module `credit-repair`, `status: draft`).

**The idea (owner's partner, 2026-12-05):** while South Texas Builders talks with a home buyer on STB Live, the
salesperson can offer credit repair too. The salesperson only puts the person in touch; **Alti handles most of
it**, and Credalti's team does the work.

## 1. Who does what

| Who | Does | Never does |
|---|---|---|
| **STB salesperson** | Notices the need ("the lender said my credit isn't there yet"), shows Credalti's short explainer, sends the person the link, or refers them with their OK | Sells credit repair, quotes a price, promises a result, sees a report or a score |
| **Alti** (Credalti's AI assistant, always labelled as AI) | Greets the person on their own phone, explains how it works, answers questions, takes the intake and the report upload, reads the report with the existing AI intake, keeps them moving with reminders | Promises results, picks what to dispute, signs anyone up on their behalf |
| **The person** | Decides what is inaccurate, signs up in writing in the app (agreement, disclosures, cancellation window) | — |
| **Credalti's team** | Checks the intake, prepares and mails the letters, answers what Alti hands over | — |

This keeps the rules the app already enforces: signup only in writing, no outcome claims, the client decides
what is disputed, no credit data on a shared or recorded screen.

## 2. The four moments

**A. In a one-on-one STB Live call (the main path).**
1. The salesperson opens **"Credit help · Credalti"** from the call's tools. STB Live shows Credalti's
   explainer inside the call: the `credit-repair` embed from the STB contract, with four views (overview, how it
   works, timeline, next steps). Both screens follow the salesperson. It is educational only: no form, no
   personal fields, nothing about this person's credit.
2. **"Start with Alti"**: the link goes to the person's own phone (the call's chat, or a text they asked for).
   The link carries the salesperson's partner code: `credalti.com/r/<code>?src=stb-live`.
3. On their phone, Alti's chat signup (`/registro`, already built) takes over: questions, intake, report, and
   the written signup when the person wants it. The salesperson goes back to the house.

**B. Partner referral: the salesperson types it in, Credalti does the rest (approved, S-4).** Any partner
salesperson (an STB salesperson, a loan officer, anyone working with the buyer) puts the person in right there:
first name, mobile number, preferred language, and a short reason from a list ("buying a home", "lender said
credit isn't ready yet", "other"), then ticks "They asked to hear from Credalti". From there **Credalti's software
does the work for them**: Credalti sends **one** message ("[Salesperson] asked us to reach out. Want to see how it
works? Reply YES"), and nothing more goes until the person answers YES (double opt-in). After YES, Alti takes over
exactly as in moment A.

The form has **no credit fields**: no score, no accounts, no SSN, no date of birth. A free-text note, if any, is
checked with the same filter the webinar form uses (`containsTaxpayerNumber`) and refused if it holds one.

The same form lives in two places, both sending to one Credalti endpoint (C-4):
- inside STB Live, for STB's salespeople during or after a call;
- in Credalti's partner portal, for partners who are not on STB Live (loan officers, realtors).

These are the bones only; the details (more fields, bulk entry, what the partner sees next) come later.

**C. In an STB webinar.** The offer card "Getting credit-ready for your home?" opens Credalti's `/live` flow with
STB's partner code (the same card design as Credalti's own classes).

**D. Back to STB.** The salesperson sees only the stage, in Credalti's existing partner portal: referred, started,
signed, in progress, home-ready. When the client chooses to share their home-ready milestones (the after-care
path, `docs/AFTERCARE.md`), STB can see that they are getting ready to build. Credit data never goes back.

## 3. What crosses between the two systems

| Direction | What | How |
|---|---|---|
| STB → Credalti | Partner code, source `stb-live`; for moment B also first name, mobile number, language, reason, and the record of the person's OK | The link's query string; for B, a signed server call |
| Credalti → STB | Stage only (referred → home-ready) | The partner portal today; later a stage webhook through the existing outbox |
| Never, either way | Reports, scores, accounts, items, letters, SSN, date of birth, what the person said to Alti | — |

STB Live's own rule already says the same ("No credit report, score, account number, SSN, date of birth or
dispute content crosses the protocol, the STB Live API, STB Live logs or a recording").

## 4. Daily: one account each (recommended)

- **Credalti's own classes** run on **Credalti's own Daily account** (`docs/WEBINAR-PLAN.md`).
- **A Credalti explainer inside an STB call** runs in **STB's** Daily room. Credalti only provides the embedded
  page, so no Credalti Daily key is involved.
- Why separate: each account gets its own free minutes; the costs land on the right company; a leaked key
  affects one company only; and STB Live today has one Daily key per deployment (its gap G-2).
- When sharing would make sense: only if STB Live later hosts Credalti-branded calls for Credalti's own staff.
  Then STB's planned per-organization credentials (`organization_integrations`) would hold Credalti's key, and
  the accounts still stay separate.

## 5. What to build, in order (each needs the owner's OK first)

| # | Where | What | Size |
|---|---|---|---|
| C-1 | Credalti, settings only | Make South Texas Builders a referral partner, with one partner code per salesperson (S-2), commission set to none (S-3). **Works today with no code:** links `/r/<code>` already credit the partner, and the portal already shows stages | none |
| C-2 | Credalti | The `/embed/live` explainer that STB's contract describes: four views, English and Spanish, animated Alti, "Start with Alti". The embed signature check comes from STB's `EMBED-PROTOCOL.md` §7 | small–medium |
| C-3 | STB Live | Turn on the `credit-repair` module for STB's salespeople; add the "Credit help · Credalti" card to the call tools; put the salesperson's code on the link | small |
| C-4 | Credalti | Partner referral intake for moment B: one endpoint with a signed per-partner key; the form in Credalti's partner portal; first name, mobile, language and reason only; the double opt-in message; no second message without YES | small–medium |
| C-4b | STB Live | The same referral form inside STB Live, posting to C-4 | small |
| C-5 | Credalti → STB | Stage webhook so the salesperson sees progress inside STB Live, not only in Credalti's portal | small |
| C-6 | Credalti | Allow a builder as a home-ready sharing partner (today only a real estate agent or a loan officer can receive it) | small |

Testing follows the house levels: A (local, made-up people), B (both staging sites, a test partner code, the
team's own phones), C (a real salesperson on a real phone with a made-up customer).

## 6. For the lawyer, later (not researched now)

Confirm that an unpaid collaboration with STB and loan officers needs nothing more (S-3: no commission); the opt-in wording for moment B; whether the explainer inside a sales call changes how the Credit
Repair Organizations Act or the Telemarketing Sales Rule apply; and recording, if STB calls are ever recorded.

## 7. Decisions

| # | Decision | Status |
|---|---|---|
| S-1 | Direction: the salesperson only connects the person; Credalti's software, Alti and the written signup do the rest | Agreed in principle (owner, 2026-12-05); details later |
| S-2 | One partner code per salesperson, so each one sees their own people | **Decided** (owner took the recommendation) |
| S-3 | Commission | **Decided: none.** It is a collaboration |
| S-4 | Moment B, partner referral with double opt-in | **Decided: yes** |
| S-5 | Separate Daily accounts | **Decided: yes** |
| S-6 | Order: C-1 now (settings only), then C-2 and C-3, then C-4 / C-4b, then C-5 and C-6 | Open |
