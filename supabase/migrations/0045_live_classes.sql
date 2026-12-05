-- Credalti Live classes, step 1 (docs/WEBINAR-PLAN.md §5): the class runs in
-- our own room, everyone enters through ONE link per class by giving a first
-- name and a phone number, and registrants who ask for it get text reminders.
--
--   - webinars.live_room: the class runs in Credalti's own room
--     (/webinar/<slug>/sala) instead of only Zoom or a social live;
--   - webinar_registrations: a SEPARATE, unticked text-reminders consent,
--     recorded like the WhatsApp/email one (version and hash of the words);
--     attendance can come from the room itself;
--   - webinar_room_entries: one row per phone per class, written at the door.
--     The phone is how they get in, NOT a consent to messages: follow-ups go
--     only to an entry whose own unticked box was ticked (recorded the same way);
--   - webinar_messages: text messages are allowed for the class's own
--     reminders only (confirmation, 1 day, 1 hour, live, replay), never for
--     the follow-ups; and only to a registration whose text box was ticked.

alter table public.webinars add column live_room boolean not null default false;

-- ── Registrations: the text-reminders consent; attendance from the room ──

alter table public.webinar_registrations
  add column text_consent boolean not null default false,
  add column text_consent_version text check (text_consent_version is null or char_length(text_consent_version) <= 40),
  add column text_consent_hash text check (text_consent_hash is null or text_consent_hash ~ '^[0-9a-f]{64}$'),
  add constraint webinar_registrations_text_consent_recorded check (not text_consent or (text_consent_version is not null and text_consent_hash is not null));

alter table public.webinar_registrations drop constraint webinar_registrations_attendance_source_check;
alter table public.webinar_registrations add constraint webinar_registrations_attendance_source_check
  check (attendance_source is null or attendance_source in ('zoom_csv', 'manual', 'room'));

-- What a registration is never changes (now including the text consent); only its attendance and the opt-out are recorded on it.
create or replace function public.webinar_registrations_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'webinar_registrations: a registration is a record and is never deleted';
  end if;
  if new.webinar_id <> old.webinar_id or new.first_name <> old.first_name or new.last_name is distinct from old.last_name
      or new.phone_e164 <> old.phone_e164 or new.email is distinct from old.email or new.state <> old.state or new.served <> old.served
      or new.reminders_consent <> old.reminders_consent or new.consent_version is distinct from old.consent_version
      or new.consent_text_hash is distinct from old.consent_text_hash or new.attribution <> old.attribution or new.created_at <> old.created_at
      or new.text_consent <> old.text_consent or new.text_consent_version is distinct from old.text_consent_version
      or new.text_consent_hash is distinct from old.text_consent_hash then
    raise exception 'webinar_registrations: what the person gave never changes';
  end if;
  if old.reminders_opted_out_at is not null and new.reminders_opted_out_at is distinct from old.reminders_opted_out_at then
    raise exception 'webinar_registrations: an opt-out stays';
  end if;
  return new;
end;
$$;

-- ── The door: one row per phone per class ──

create table public.webinar_room_entries (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars (id) on delete restrict,
  -- The registration with the same phone for this class, when there is one.
  registration_id uuid references public.webinar_registrations (id) on delete restrict,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 60),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  locale text not null check (locale in ('en', 'es')),
  followup_consent boolean not null default false,
  consent_version text check (consent_version is null or char_length(consent_version) <= 40),
  consent_text_hash text check (consent_text_hash is null or consent_text_hash ~ '^[0-9a-f]{64}$'),
  consent_ip text check (consent_ip is null or char_length(consent_ip) <= 64),
  consent_user_agent text check (consent_user_agent is null or char_length(consent_user_agent) <= 300),
  attribution jsonb not null default '{}' check (jsonb_typeof(attribution) = 'object' and octet_length(attribution::text) <= 2000),
  entries integer not null default 1 check (entries between 1 and 1000),
  first_entered_at timestamptz not null default now(),
  last_entered_at timestamptz not null default now(),
  constraint webinar_room_entries_one_per_phone unique (webinar_id, phone_e164),
  constraint webinar_room_entries_consent_recorded check (not followup_consent or (consent_version is not null and consent_text_hash is not null))
);

create index webinar_room_entries_webinar_idx on public.webinar_room_entries (webinar_id, first_entered_at);
alter table public.webinar_room_entries enable row level security;
create policy "admins and sales read room entries" on public.webinar_room_entries
  for select using (public.staff_role() in ('admin', 'sales'));

-- An entry is never deleted; who entered never changes; a consent once given stays (STOP is recorded in message_opt_outs).
create function public.webinar_room_entries_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'webinar_room_entries: an entry is a record and is never deleted';
  end if;
  if new.webinar_id <> old.webinar_id or new.phone_e164 <> old.phone_e164 or new.first_entered_at <> old.first_entered_at then
    raise exception 'webinar_room_entries: who entered, and when first, never changes';
  end if;
  if old.registration_id is not null and new.registration_id is distinct from old.registration_id then
    raise exception 'webinar_room_entries: the matched registration never changes';
  end if;
  if old.followup_consent and (not new.followup_consent or new.consent_version is distinct from old.consent_version or new.consent_text_hash is distinct from old.consent_text_hash) then
    raise exception 'webinar_room_entries: a recorded consent never changes';
  end if;
  if new.entries < old.entries then
    raise exception 'webinar_room_entries: the count of entries only grows';
  end if;
  return new;
end;
$$;

create trigger webinar_room_entries_guard before update or delete on public.webinar_room_entries
  for each row execute function public.webinar_room_entries_guard();

-- ── Text messages, for the class's own reminders only ──

alter table public.webinar_messages drop constraint webinar_messages_kind_check;
alter table public.webinar_messages add constraint webinar_messages_kind_check
  check (kind in ('confirmation', 'week', 'day', 'hour', 'live', 'replay', 'followup_2', 'followup_5'));
alter table public.webinar_messages drop constraint webinar_messages_channel_check;
alter table public.webinar_messages add constraint webinar_messages_channel_check
  check (channel in ('whatsapp', 'email', 'sms'));
alter table public.webinar_messages add constraint webinar_messages_sms_reminders_only
  check (channel <> 'sms' or kind in ('confirmation', 'day', 'hour', 'live', 'replay'));

-- A text goes only to a registration whose own text box was ticked.
create function public.webinar_messages_sms_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.channel = 'sms' and not exists (
    select 1 from public.webinar_registrations r where r.id = new.registration_id and r.text_consent and r.reminders_opted_out_at is null
  ) then
    raise exception 'webinar_messages: no text without that registration''s text consent';
  end if;
  return new;
end;
$$;

create trigger webinar_messages_sms_consent before insert on public.webinar_messages
  for each row execute function public.webinar_messages_sms_consent();
