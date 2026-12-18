# Learning center (`/equipo/aprende`)

A place in the team console where new people learn how Itzel and Mario sell on WhatsApp, and prove it.

## Where the content comes from

- Itzel's sales manual (MIAM Credit Builders) and two voice notes in which she explains how she works.
- Rewritten for Credalti: Credit Repair Cloud for now, our own software later.
- No real client data anywhere: every lead, name and number in the lessons and practice is made up. The client quote that was shared as an example is **not** in the repo.

## What is built (modules 1–4)

| # | Module | Questions |
|---|--------|-----------|
| 1 | How we work: keep it simple | 4 |
| 2 | The first message | 4 |
| 3 | Learn their situation and ask for the report | 5 |
| 4 | The report and Credit Repair Cloud | 5 |

Each module has a short lesson, a few lines to say ("Dilo así", with a Copy button), and a quiz.
- A wrong answer shows why it's wrong, and the question comes back at the end of the quiz. You pass only when every question is right.
- Each module opens after the one before it is passed.
- "Practice with a sample lead": 7 made-up WhatsApp leads. You type your reply and it's checked against the rules below, then a model answer is shown.

## The rules the practice checks

- Short message, ending with a question.
- **No unverified prices in chat.** Show approved written plan terms before asking for documents. Verify any trial and disclose renewal price and date, cancellation and commission. Use private upload links for documents and ask for only LISTO by chat.
- **No private data on WhatsApp:** no Social Security number, no date of birth, no card number. If the lead sends it, say we don't take it there and point to the safe way.
- **No promises:** no "we'll remove it", no score increase, no timeline, no guarantee.
- No pressure. Acknowledge what the lead said.

## Why modules 5–8 wait

The draft is in `docs/LEARNING-MODULES-5-8-DRAFT.md` (in Spanish, for Itzel and Mario; it is not in the app). Modules 5 (reading the review and the quote), 6 (explaining the quote), 7 ("no money" / "later") and 8 (signup and welcome) touch price and payment. Itzel's manual closes on a sales call and takes "$100 today". For Credalti that conflicts with:
- **TSR, 16 C.F.R. 310.4(a)(2):** credit repair sold over the phone can't be paid until 6 months after results. Credalti's design: calls are for questions only. Price, signup and payment happen in writing, in the app (docs/SALES-FLOW.md).
- **CROA, 15 U.S.C. §1679b(b):** no fee before the service is performed (docs/BILLING.md refuses deposits).

Wording in the sample quote also needs the attorney's eye: "get your scores where they need to be", "attack every listing", and pay-for-delete.

The attorney checks those points, and Itzel and Mario approve modules 5–8, before they go up.

## How it works

- **Progress** is kept in the browser (localStorage key `credalti-learn:<handle>`). With the database, it is also saved to the teammate's account (`staff_learning_progress`, migration **0047**), through `GET`/`POST /api/staff/training/progress`.
  - The server keeps only known module, question and scenario ids and small whole numbers (`sanitizeProgress`).
  - It merges what is sent with what is saved (`mergeProgress`): the first pass date, the most misses and the best score are kept. Two devices end up with the same record.
  - Row level security: each teammate reads their own row; administrators read everyone's; only the server writes.
  - On the demo site there is no database, so progress stays in the browser.
- **The owner's board** (`/equipo/aprende?tablero=1`, linked as "Team progress" on the path; administrators only, `team.manage`) shows:
  - one line per active teammate: modules passed out of 8, the module they're on, practice (scenarios tried and the average best score), and the question they miss most;
  - the 3 questions the team misses most, counting only the people who reached that module.
  - Data: `GET /api/staff/training/board`, shaped by `src/lib/training/board.ts`. On the demo site it shows you plus three made-up teammates.
  - **Before going live, apply migration 0047** to the real database (it is in `supabase/setup.sql`).
- **Alti coaching** (an optional tip and rewrite after the rule check): `POST /api/staff/training/coach`. It needs Supabase (a signed-in staff member) and `ANTHROPIC_API_KEY`. The model can be changed with `TRAINING_MODEL`. Each tip costs a few cents. It is limited to 10 requests a minute per person. The tip and rewrite are thrown away if they contain a promise or a claim the guardrails flag. On the demo site (no Supabase, no key), the button is hidden.
- Code:
  - `src/lib/training/modules.ts` (content);
  - `progress.ts` (quiz queue and progress);
  - `practice.ts` (scenarios and the rule check);
  - `coachModel.ts` (Alti);
  - `src/components/staff/learn/LearningCenter.tsx`.
- Tests: `src/lib/__tests__/training.test.ts` and `src/lib/__tests__/db/learningProgress.test.ts` (the migration, row level security and both routes). These are **Level A** (made-up data, no network).

## Later

- Modules 5–8 after approval. The draft for Itzel and Mario is in `docs/LEARNING-MODULES-5-8-DRAFT.md`.
- A practice **phone call** with an AI lead (needs the owner's OK, because it costs money).
