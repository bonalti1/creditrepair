-- Live classes, step 2: the class itself (docs/WEBINAR-PLAN.md §6–7,
-- docs/WEBINAR-STEP2.md). What happens in Credalti's room while the class
-- runs: the shared state every screen follows, the questions and the chat
-- (with Alti's answers), the votes, the raised hands, and the next-step taps.
--
-- Who writes: the server only (service role), after checking the person's
-- room pass or the teammate's permission. Who reads: every member of staff
-- (no phone or email is stored here: a person is their room entry and the
-- first name they typed). Viewers never read these tables directly: the
-- server hands them one cached snapshot per class.

-- ── Recording (on by default, a switch per class) and Alti on its own ──

alter table public.webinars add column record_class boolean not null default true;

-- Off: Alti's public answers wait for a teammate's OK. On: they post on their
-- own (still checked: no promise, no personal detail, no price). One switch
-- for every class, flipped by the team once they trust it.
alter table public.team_settings add column class_alti_autopilot boolean not null default false;
alter table public.team_settings add column class_alti_autopilot_by text check (class_alti_autopilot_by is null or char_length(class_alti_autopilot_by) <= 80);
alter table public.team_settings add column class_alti_autopilot_at timestamptz;

-- ── The shared state of one class ──

create table public.webinar_class_state (
  webinar_id uuid primary key references public.webinars (id) on delete restrict,
  -- Goes up by one on every change anyone can see; screens ask "anything after N?".
  revision bigint not null default 1,
  -- The part of the run of show on now (0 = before the class).
  step integer not null default 0 check (step between 0 and 50),
  on_air_text text check (on_air_text is null or char_length(on_air_text) <= 500),
  on_air_count integer not null default 0 check (on_air_count between 0 and 100000),
  next_step_shown boolean not null default false,
  -- What the room is doing now (the video provider follows it from step F on).
  recording boolean not null default false,
  started_at timestamptz,
  ended_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by_name text check (updated_by_name is null or char_length(updated_by_name) <= 80)
);

alter table public.webinar_class_state enable row level security;
create policy "staff read the class state" on public.webinar_class_state
  for select using (public.staff_role() is not null);

-- ── Questions, chat and Alti ──

create table public.webinar_class_messages (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars (id) on delete restrict,
  -- public: the chat everyone sees; question: the Q&A list; private: one person, Alti and the team.
  channel text not null check (channel in ('public', 'question', 'private')),
  author text not null check (author in ('person', 'alti', 'staff')),
  -- The person (their room entry) for their own lines and their private chat.
  entry_id uuid references public.webinar_room_entries (id) on delete restrict,
  -- "Rosa G." style: the first name typed at the door, or the teammate's name.
  display_name text not null check (char_length(display_name) between 1 and 60),
  -- An answer points at what it answers.
  reply_to uuid references public.webinar_class_messages (id) on delete restrict,
  text text not null check (char_length(text) between 1 and 1200),
  -- posted: shown; held: a personal detail, staff only; draft: Alti waiting for an OK;
  -- skipped: a draft the team passed on; hidden: taken down by the team.
  status text not null check (status in ('posted', 'held', 'draft', 'skipped', 'hidden')),
  hold_reason text check (hold_reason is null or hold_reason in ('taxpayer_number', 'account_number', 'birth_date', 'score')),
  -- Needs a person (private chat): why, and when a teammate took it.
  handoff text check (handoff is null or handoff in ('wants_call', 'upset', 'file_change', 'held_detail')),
  handled_at timestamptz,
  handled_by_name text check (handled_by_name is null or char_length(handled_by_name) <= 80),
  -- Alti's line: where its words came from (the model, or the site's own library).
  alti_source text check (alti_source is null or alti_source in ('model', 'library', 'canned')),
  approved_by_name text check (approved_by_name is null or char_length(approved_by_name) <= 80),
  edited boolean not null default false,
  votes integer not null default 0 check (votes >= 0),
  answered boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint webinar_class_messages_person_has_entry check (author <> 'person' or entry_id is not null),
  constraint webinar_class_messages_private_has_entry check (channel <> 'private' or entry_id is not null),
  constraint webinar_class_messages_only_alti_drafts check (status <> 'draft' or author = 'alti'),
  constraint webinar_class_messages_held_reason check ((status = 'held') = (hold_reason is not null) or status = 'hidden')
);

create index webinar_class_messages_webinar_idx on public.webinar_class_messages (webinar_id, created_at);
create index webinar_class_messages_entry_idx on public.webinar_class_messages (entry_id, created_at) where entry_id is not null;
create index webinar_class_messages_reply_idx on public.webinar_class_messages (reply_to) where reply_to is not null;

alter table public.webinar_class_messages enable row level security;
create policy "staff read class messages" on public.webinar_class_messages
  for select using (public.staff_role() is not null);

-- A line's author, its person and its words never change once posted (an edit
-- is only Alti's draft before it goes out); a line is never deleted, only hidden.
create function public.webinar_class_messages_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'webinar_class_messages: a line is a record and is never deleted (hide it)';
  end if;
  if new.webinar_id <> old.webinar_id or new.channel <> old.channel or new.author <> old.author
     or new.entry_id is distinct from old.entry_id or new.created_at <> old.created_at or new.reply_to is distinct from old.reply_to then
    raise exception 'webinar_class_messages: who wrote a line, where and when never changes';
  end if;
  if new.text <> old.text and not (old.author = 'alti' and old.status = 'draft') then
    raise exception 'webinar_class_messages: only Alti''s draft may be edited, before it posts';
  end if;
  if old.status = 'held' and new.status = 'posted' then
    raise exception 'webinar_class_messages: a held line never becomes public';
  end if;
  if new.votes < old.votes - 1 then
    raise exception 'webinar_class_messages: votes change one at a time';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger webinar_class_messages_guard before update or delete on public.webinar_class_messages
  for each row execute function public.webinar_class_messages_guard();

-- ── Votes: one per person per question ──

create table public.webinar_class_votes (
  message_id uuid not null references public.webinar_class_messages (id) on delete restrict,
  entry_id uuid not null references public.webinar_room_entries (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (message_id, entry_id)
);

alter table public.webinar_class_votes enable row level security;
create policy "staff read class votes" on public.webinar_class_votes
  for select using (public.staff_role() is not null);

create function public.webinar_class_votes_count()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.webinar_class_messages set votes = votes + 1 where id = new.message_id;
    return new;
  end if;
  update public.webinar_class_messages set votes = greatest(votes - 1, 0) where id = old.message_id;
  return old;
end;
$$;

create trigger webinar_class_votes_count after insert or delete on public.webinar_class_votes
  for each row execute function public.webinar_class_votes_count();

-- ── Raised hands and the stage ──

create table public.webinar_class_hands (
  webinar_id uuid not null references public.webinars (id) on delete restrict,
  entry_id uuid not null references public.webinar_room_entries (id) on delete restrict,
  display_name text not null check (char_length(display_name) between 1 and 60),
  state text not null check (state in ('raised', 'on_stage', 'down')),
  note text check (note is null or char_length(note) <= 200),
  raised_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_name text check (updated_by_name is null or char_length(updated_by_name) <= 80),
  primary key (webinar_id, entry_id)
);

alter table public.webinar_class_hands enable row level security;
create policy "staff read class hands" on public.webinar_class_hands
  for select using (public.staff_role() is not null);

-- ── Next-step taps (for the after-class report) ──

create table public.webinar_class_taps (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars (id) on delete restrict,
  entry_id uuid not null references public.webinar_room_entries (id) on delete restrict,
  kind text not null check (kind in ('upload', 'report', 'call', 'signup')),
  created_at timestamptz not null default now(),
  constraint webinar_class_taps_once unique (webinar_id, entry_id, kind)
);

alter table public.webinar_class_taps enable row level security;
create policy "staff read class taps" on public.webinar_class_taps
  for select using (public.staff_role() is not null);

-- ── Every visible change moves the class's revision ──

create function public.webinar_class_bump()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  w uuid;
begin
  -- (A vote moves its question's count, so the question's own update moves the revision.)
  w := coalesce(new.webinar_id, old.webinar_id);
  insert into public.webinar_class_state (webinar_id) values (w)
    on conflict (webinar_id) do update set revision = public.webinar_class_state.revision + 1, updated_at = now();
  return null;
end;
$$;

create trigger webinar_class_messages_bump after insert or update on public.webinar_class_messages
  for each row execute function public.webinar_class_bump();
create trigger webinar_class_hands_bump after insert or update on public.webinar_class_hands
  for each row execute function public.webinar_class_bump();

-- The state's own changes move it too (the trigger above inserts with the default revision).
create function public.webinar_class_state_bump()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.step, new.on_air_text, new.on_air_count, new.next_step_shown, new.recording, new.started_at, new.ended_at)
     is distinct from (old.step, old.on_air_text, old.on_air_count, old.next_step_shown, old.recording, old.started_at, old.ended_at)
     and new.revision = old.revision then
    new.revision := old.revision + 1;
  end if;
  return new;
end;
$$;

create trigger webinar_class_state_bump before update on public.webinar_class_state
  for each row execute function public.webinar_class_state_bump();
