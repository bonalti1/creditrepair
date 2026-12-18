-- A STOP may precede signup or reach another integration after signup.
-- Compare the actual event times, with STOP winning a tie. Never let an
-- older delivery (or a retry of START) start messages again.
alter table public.message_opt_outs add column inbound_ref text unique;
alter table public.live_sms_opt_outs add column inbound_ref text unique;
create index message_opt_outs_phone_idx on public.message_opt_outs(phone_e164, at desc) where phone_e164 is not null;
create index if not exists profiles_phone_idx on public.profiles(phone_e164) where phone_e164 is not null;

create function public.contact_opt_out(p_user_id uuid, p_phone text)
returns jsonb language sql stable set search_path = '' as $$
  -- A booked number can differ from the profile's own. A START on a
  -- different number must not override the account's current STOP.
  with subjects as (
    select id, phone_e164 from public.profiles where id = p_user_id or phone_e164 = p_phone
    union all
    select p_user_id, null where p_user_id is not null and not exists
      (select 1 from public.profiles where id = p_user_id)
    union all
    select null, p_phone where p_phone is not null and not exists
      (select 1 from public.profiles where phone_e164 = p_phone)
  )
  select jsonb_build_object('at', event.at, 'keyword', event.keyword, 'channel', event.channel)
    from subjects s cross join lateral (
      select kind, at, keyword, channel from public.message_opt_outs
       where user_id = s.id or phone_e164 = s.phone_e164
       order by at desc, kind desc limit 1
    ) event
   where event.kind = 'opt_out' order by event.at desc limit 1
$$;

-- Applies equally to direct app writes, email links, staff and provider
-- callbacks. The row and cancellation commit together.
create function public.stop_contact_queue() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind = 'opt_out' and public.contact_opt_out(new.user_id, new.phone_e164) is not null then
    update public.outbound_messages set status = 'cancelled', note = 'opted_out'
      where status = 'queued' and (user_id = new.user_id or user_id in
        (select id from public.profiles where phone_e164 = new.phone_e164));
  end if;
  return new;
end
$$;
create trigger stop_contact_queue after insert on public.message_opt_outs
  for each row execute function public.stop_contact_queue();

-- One durable receipt per comment handoff. No social profile, message or
-- credit information in the receipt. Only mark it received when saved.
alter table public.live_leads add column comment_received_at timestamptz;
alter table public.waitlist add column comment_receipt text unique;
create table public.live_comment_receipts (
  receipt text primary key check (length(receipt) = 64),
  lead_id uuid not null references public.leads(id),
  received_at timestamptz not null default now()
);
alter table public.live_comment_receipts enable row level security;
-- The original form grant is immutable. When a viewer first submits
-- the actual review form, its explicit grant supersedes earlier social
-- wording, which may only have authorized one channel.
create or replace function public.live_leads_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'live_leads: a funnel record goes with its lead, never alone';
  end if;
  if new.lead_id <> old.lead_id or new.first_at <> old.first_at then
    raise exception 'live_leads: the lead and the first touch never change';
  end if;
  new.tag := old.tag;
  new.platform := coalesce(old.platform, new.platform);
  new.keyword := coalesce(old.keyword, new.keyword);
  new.campaign := coalesce(old.campaign, new.campaign);
  new.src := coalesce(old.src, new.src);
  if old.consent_messages_at is not null and (old.form_at is not null or new.form_at is null) then new.consent_messages_at := old.consent_messages_at; new.consent_messages_text := old.consent_messages_text; end if;
  if old.consent_report_at is not null then new.consent_report_at := old.consent_report_at; new.consent_report_text := old.consent_report_text; end if;
  if old.form_at is not null then new.form_at := old.form_at; end if;
  if old.video_sent_at is not null then new.video_sent_at := old.video_sent_at; end if;
  if old.video_opened_at is not null then new.video_opened_at := old.video_opened_at; end if;
  if old.video_watched_at is not null then new.video_watched_at := old.video_watched_at; end if;
  if old.started_at is not null then new.started_at := old.started_at; end if;
  return new;
end;
$$;

create function public.save_live_comment(p_receipt text, p_lead_id uuid, p_details text)
returns boolean language plpgsql set search_path = '' as $$
declare
  details jsonb := p_details::jsonb;
begin
  insert into public.live_comment_receipts(receipt, lead_id)
    values (p_receipt, p_lead_id) on conflict do nothing;
  if not found then return false; end if;
  -- No handoff may overwrite a completed form or change an email recipient.
  update public.live_leads set
    first_name = coalesce(first_name, details->>'name'),
    email = coalesce(email, details->>'email'),
    state = coalesce(state, details->>'state'),
    locale = coalesce(locale, details->>'locale'),
    consent_messages_at = case when details->>'permission' is not null then (details->>'permissionAt')::timestamptz else consent_messages_at end,
    consent_messages_text = coalesce(details->>'permission', consent_messages_text),
    last_at = greatest(last_at, now()), comment_received_at = now()
   where lead_id = p_lead_id;
  if not found then raise exception 'live_lead_not_saved'; end if;
  return true;
end
$$;

-- Two different provider messages can arrive together. Serialize a claim
-- per lead across workers and keep the same seven-day rule as replies.ts.
create function public.live_reply_window() returns trigger language plpgsql set search_path = '' as $$
begin
  perform 1 from public.leads where id = new.lead_id for update;
  if exists (
    select 1 from public.live_replies where phone_e164 = new.phone_e164 and keyword = new.keyword
      and status <> 'failed' and created_at > new.created_at - interval '168 hours'
  ) then
    raise unique_violation using message = 'recent_live_reply';
  end if;
  return new;
end
$$;
create trigger live_reply_window before insert on public.live_replies
  for each row execute function public.live_reply_window();

-- Commit erasure of every related record together after storage deletion.
-- An interrupted import or manual purge remains visible to the next sweep.
alter table public.live_reviews add column purge_requested_at timestamptz;
create function public.finish_live_purge(p_review uuid, p_at timestamptz)
returns void language plpgsql set search_path = '' as $$
declare
  lead uuid;
begin
  select lead_id into strict lead from public.live_reviews where id = p_review for update;
  update public.live_report_files set status = 'deleted', envelope = null, reasons = '{}', deleted_at = p_at
    where review_id = p_review and deleted_at is null;
  update public.live_videos set deleted_at = p_at where review_id = p_review and deleted_at is null;
  update public.lead_audits set snapshot = null, token_hash = null, deleted_at = p_at
    where review_id = p_review and deleted_at is null;
  update public.live_leads set report_deleted_at = p_at where lead_id = lead;
  update public.live_reviews set raw = null, overview = null, scores = null, problems = '{}',
    deleted_at = coalesce(deleted_at, p_at), purge_requested_at = null,
    status = case when imported_at is null then 'deleted' else 'imported' end
    where id = p_review;
end
$$;

revoke execute on function public.contact_opt_out(uuid,text), public.stop_contact_queue(),
  public.save_live_comment(text,uuid,text), public.live_reply_window(), public.finish_live_purge(uuid,timestamptz)
  from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.contact_opt_out(uuid,text), public.save_live_comment(text,uuid,text),
      public.finish_live_purge(uuid,timestamptz) to service_role;
  end if;
end
$$;
