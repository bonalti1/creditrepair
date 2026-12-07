-- The learning center's progress (docs/LEARNING-CENTER.md): one row per
-- member of staff, with which modules they passed, which questions they
-- missed, and their practice scores. No client data: the leads in the
-- practice are made up, and their typed answers are not stored.
--
-- Who writes: the server only (service role), for the signed-in member and
-- nobody else, after keeping only known ids and sane numbers
-- (sanitizeProgress in src/lib/training/progress.ts). Who reads: the member
-- their own row; administrators everyone's, for the team board
-- (team.manage, also checked by the route).

create table public.staff_learning_progress (
  user_id uuid primary key references public.staff_members (user_id) on delete cascade,
  progress jsonb not null default '{"v":1,"modules":{},"practice":{}}'::jsonb
    check (jsonb_typeof(progress) = 'object' and octet_length(progress::text) <= 20000),
  updated_at timestamptz not null default now()
);

alter table public.staff_learning_progress enable row level security;

create policy "own learning progress read" on public.staff_learning_progress
  for select using (auth.uid() = user_id);

create policy "admins read the team's learning progress" on public.staff_learning_progress
  for select using (public.staff_role() = 'admin');
