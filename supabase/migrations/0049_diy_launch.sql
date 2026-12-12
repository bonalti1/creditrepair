-- «Offer Credalti DIY to the public» (docs/SERVICE-OPTIONS.md, «Launch: only
-- Credalti Complete»). The owner's decision: at launch only Credalti Complete
-- is sold; Credalti DIY keeps being built and tested by the team and is
-- announced later, by flipping this switch on /equipo/planes. No redeploy.
--
--   diy_launch_changes   Each time an administrator turned the switch on or
--                        off: who and when. The newest row is the current
--                        state; with no row, the switch is OFF. Append-only.
--
-- The switch only decides whether DIY is OFFERED to new people (the website,
-- the signup, the video page, Alti, invitations, "My option"). It never
-- bypasses the attorney gate: a DIY agreement is signed only when its text is
-- approved (NEXT_PUBLIC_DIY_AGREEMENT_APPROVED_VERSION) and an approved DIY
-- plan is offered (readiness.ts). Clients who already signed DIY keep their
-- service untouched.
--
-- Who reads: administrators (the console's history). Everyone else learns the
-- state from the server, which reads it with the service role
-- (public.diy_offered() for the database itself). Who writes: an
-- administrator, as themselves (the policy checks the role and the author);
-- the server writes it with the service role after requireCapability.

create table public.diy_launch_changes (
  seq bigint generated always as identity primary key,
  offered boolean not null,
  changed_by uuid references auth.users (id) on delete set null,
  changed_by_name text not null check (char_length(btrim(changed_by_name)) between 1 and 80),
  changed_at timestamptz not null default now()
);

alter table public.diy_launch_changes enable row level security;

create policy "admins read diy launch" on public.diy_launch_changes
  for select using (public.staff_role() = 'admin');

create policy "admins switch diy launch" on public.diy_launch_changes
  for insert with check (public.staff_role() = 'admin' and changed_by = auth.uid());

create trigger diy_launch_changes_append_only
  before update or delete on public.diy_launch_changes
  for each row execute function public.control_append_only();

-- The current state, for the database's own checks and the server: false
-- until an administrator turns it on.
create function public.diy_offered()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select c.offered from public.diy_launch_changes c order by c.seq desc limit 1), false);
$$;

revoke all on function public.diy_offered() from public;
grant execute on function public.diy_offered() to authenticated;
