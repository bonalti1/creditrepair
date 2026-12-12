-- Score history across the three bureaus (docs/BRAND.md «Score history»,
-- decided by the owner on 2026-12-11; src/lib/scores/history.ts).
--
-- The history is the scores of the stored reports (report_pulls.raw, read-only)
-- merged with the dated entries the team types here:
--
--   score_entries                 One dated set of scores for a client, typed by
--                                 a teammate (source 'manual'): up to three
--                                 scores 300–850, at least one, and an optional
--                                 note. One standing entry per client per date. Who added
--                                 it and when; who last changed it and when; the
--                                 earlier versions (history, written by the
--                                 trigger, never by the writer). "Removing" an
--                                 entry marks it removed (who and when): the row
--                                 stays.
--
--   score_history_setting_changes «Show score history to clients»: each time an
--                                 administrator turned it on or off, who and
--                                 when. The newest row is the current state;
--                                 with no row it is ON (the owner asked for the
--                                 feature). Append-only.
--
-- Who reads score_entries: the client, their own rows only; the team members
-- who can see the client's case (staff_can_see_case: administrators, and a
-- specialist for the clients assigned to them). Who writes: those same team
-- members, as themselves (the policies check the author); clients never write.
-- The server writes with the service role after requireCapability("scores.edit")
-- and the same scope check.
--
-- Who reads the switch: administrators (its history). Everyone else learns the
-- state from public.score_history_shown(), which the client's own connection
-- calls (GET /api/report).

create table public.score_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_date date not null,
  equifax smallint check (equifax is null or equifax between 300 and 850),
  experian smallint check (experian is null or experian between 300 and 850),
  transunion smallint check (transunion is null or transunion between 300 and 850),
  note text check (note is null or char_length(note) <= 280),
  source text not null default 'manual' check (source = 'manual'),
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text not null check (char_length(btrim(created_by_name)) between 1 and 80),
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  updated_by_name text check (updated_by_name is null or char_length(btrim(updated_by_name)) between 1 and 80),
  updated_at timestamptz,
  removed_by uuid references auth.users (id) on delete set null,
  removed_by_name text check (removed_by_name is null or char_length(btrim(removed_by_name)) between 1 and 80),
  removed_at timestamptz,
  -- The earlier versions, oldest first: [{at, by, equifax, experian, transunion, note}].
  history jsonb not null default '[]',
  constraint score_entries_one_score check (equifax is not null or experian is not null or transunion is not null),
  constraint score_entries_removed_pair check ((removed_at is null) = (removed_by_name is null))
);

-- One standing entry per client per date (a removed one does not count).
create unique index score_entries_one_per_day on public.score_entries (user_id, entry_date) where removed_at is null;

alter table public.score_entries enable row level security;

-- The writer sets the scores, the note and their own name; the trigger keeps
-- the rest honest: the client, the date's sanity, the author and the creation
-- time never change, every change is dated and its previous version kept, and
-- a removed entry stays removed.
create function public.score_entries_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.entry_date > (now() at time zone 'America/Chicago')::date + 1 or new.entry_date < date '2000-01-01' then
    raise exception 'score_entries: the date must be a real day, not in the future';
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_by := null;
    new.updated_by_name := null;
    new.updated_at := null;
    new.removed_by := null;
    new.removed_by_name := null;
    new.removed_at := null;
    new.history := '[]'::jsonb;
    return new;
  end if;
  if new.user_id is distinct from old.user_id or new.source is distinct from old.source
     or new.created_by is distinct from old.created_by or new.created_by_name is distinct from old.created_by_name
     or new.created_at is distinct from old.created_at then
    raise exception 'score_entries: the client, the source and who added it never change';
  end if;
  if old.removed_at is not null then
    raise exception 'score_entries: a removed entry stays removed';
  end if;
  if new.removed_at is not null or new.removed_by_name is not null then
    -- Removing: only the mark changes.
    if new.removed_by_name is null then
      raise exception 'score_entries: removing needs who removed it';
    end if;
    new.entry_date := old.entry_date;
    new.equifax := old.equifax;
    new.experian := old.experian;
    new.transunion := old.transunion;
    new.note := old.note;
    new.updated_by := old.updated_by;
    new.updated_by_name := old.updated_by_name;
    new.updated_at := old.updated_at;
    new.history := old.history;
    new.removed_at := now();
    return new;
  end if;
  if new.updated_by_name is null then
    raise exception 'score_entries: a change needs who made it';
  end if;
  new.removed_by := null;
  new.history := old.history || jsonb_build_array(jsonb_build_object(
    'at', coalesce(old.updated_at, old.created_at),
    'by', coalesce(old.updated_by_name, old.created_by_name),
    'date', old.entry_date,
    'equifax', old.equifax,
    'experian', old.experian,
    'transunion', old.transunion,
    'note', old.note
  ));
  new.updated_at := now();
  return new;
end;
$$;

create trigger score_entries_guard
  before insert or update on public.score_entries
  for each row execute function public.score_entries_guard();

create policy "own score entries read" on public.score_entries
  for select using (user_id = auth.uid());

create policy "staff read score entries" on public.score_entries
  for select using (public.staff_can_see_case(user_id));

create policy "staff add score entries" on public.score_entries
  for insert with check (public.staff_can_see_case(user_id) and created_by = auth.uid());

create policy "staff change score entries" on public.score_entries
  for update using (public.staff_can_see_case(user_id))
  with check (
    public.staff_can_see_case(user_id)
    and ((removed_at is null and updated_by = auth.uid()) or (removed_at is not null and removed_by = auth.uid()))
  );

-- No delete policy: an entry is marked removed, never deleted (the service
-- role still can, and deleting the client's account removes their entries).

-- ── «Show score history to clients» ───────────────────────────────────────

create table public.score_history_setting_changes (
  seq bigint generated always as identity primary key,
  shown boolean not null,
  changed_by uuid references auth.users (id) on delete set null,
  changed_by_name text not null check (char_length(btrim(changed_by_name)) between 1 and 80),
  changed_at timestamptz not null default now()
);

alter table public.score_history_setting_changes enable row level security;

create policy "admins read score history setting" on public.score_history_setting_changes
  for select using (public.staff_role() = 'admin');

create policy "admins switch score history" on public.score_history_setting_changes
  for insert with check (public.staff_role() = 'admin' and changed_by = auth.uid());

create trigger score_history_setting_changes_append_only
  before update or delete on public.score_history_setting_changes
  for each row execute function public.control_append_only();

-- The current state, for the client's own connection and the server: true
-- until an administrator turns it off.
create function public.score_history_shown()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select c.shown from public.score_history_setting_changes c order by c.seq desc limit 1), true);
$$;

revoke all on function public.score_history_shown() from public;
grant execute on function public.score_history_shown() to authenticated;
