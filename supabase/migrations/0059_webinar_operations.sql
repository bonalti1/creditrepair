-- Existing events keep their producer's setting. New events require an explicit recording choice.
alter table public.webinars alter column record_class set default false;

-- A room entry, measured video presence and permission to follow up are separate.
-- Preserve historical attendance. New attendance needs five observed minutes.
alter table public.webinar_room_entries
  add column video_joined_at timestamptz,
  add column video_last_seen_at timestamptz,
  add column video_seconds integer not null default 0 check (video_seconds >= 0),
  add column video_failed_at timestamptz,
  add column followup_at timestamptz,
  add column claimed_by uuid references auth.users(id),
  add column claimed_at timestamptz,
  add column resolved_at timestamptz,
  add column resolution text check (resolution in ('sent','skipped')),
  add constraint webinar_task_owner check (claimed_by is null or (claimed_at is not null and followup_consent)),
  add constraint webinar_task_closed check (resolution is null or (resolved_at is not null and claimed_by is not null));
create index webinar_open_walkins on public.webinar_room_entries(followup_at, id)
  where followup_consent and registration_id is null and resolution is null;

-- One round trip even when a viewer reconnects. Never replace the original attribution.
create function public.webinar_enter(p_input text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  j jsonb := p_input::jsonb;
  wid uuid := (j->>'webinar_id')::uuid;
  phone text := j->>'phone_e164';
  at_time timestamptz := (j->>'at')::timestamptz;
  consent boolean := (j->>'followup_consent')::boolean;
  reg uuid;
  e public.webinar_room_entries%rowtype;
begin
  if not exists (select 1 from public.webinars w where w.id = wid and w.live_room and w.status = 'published'
      and at_time >= w.starts_at - interval '30 minutes' and at_time < w.starts_at + w.duration_minutes * interval '1 minute'
      and not exists (select 1 from public.webinar_class_state s where s.webinar_id = w.id and s.ended_at is not null))
    then return null; end if;
  select r.id into reg from public.webinar_registrations r where r.webinar_id = wid and r.phone_e164 = phone;
  insert into public.webinar_room_entries as prior
    (webinar_id,registration_id,first_name,phone_e164,locale,attribution,first_entered_at,last_entered_at,
     followup_consent,followup_at,consent_version,consent_text_hash,consent_ip,consent_user_agent)
    values (wid,reg,j->>'first_name',phone,j->>'locale',coalesce(j->'attribution','{}'::jsonb),at_time,at_time,
      consent,case when consent then at_time end,j->>'consent_version',j->>'consent_text_hash',j->>'consent_ip',j->>'consent_user_agent')
    on conflict (webinar_id,phone_e164) do update set
      last_entered_at = greatest(prior.last_entered_at, excluded.last_entered_at),
      entries = least(1000,prior.entries+1),
      registration_id = coalesce(prior.registration_id, excluded.registration_id),
      followup_consent = prior.followup_consent or excluded.followup_consent,
      followup_at = case when prior.followup_consent then prior.followup_at else excluded.followup_at end,
      consent_version = coalesce(prior.consent_version,excluded.consent_version),
      consent_text_hash = coalesce(prior.consent_text_hash,excluded.consent_text_hash),
      consent_ip = case when prior.followup_consent then prior.consent_ip else excluded.consent_ip end,
      consent_user_agent = case when prior.followup_consent then prior.consent_user_agent else excluded.consent_user_agent end
    returning * into e;
  return jsonb_build_object('entryId',e.id,'registered',e.registration_id is not null,'returning',e.entries>1,'firstName',e.first_name);
end;
$$;

-- Only adjacent playback heartbeats count. Missing or late signals do not
-- imply the viewer stayed for the whole class. Times are set in the route.
create function public.webinar_presence(p_webinar uuid,p_entry uuid,p_at timestamptz,p_playing boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  e public.webinar_room_entries%rowtype;
begin
  if not exists (select 1 from public.webinars w join public.webinar_class_state s on s.webinar_id=w.id
      where w.id=p_webinar and w.status='published' and w.live_room and s.started_at<=p_at and s.ended_at is null
      and p_at>=w.starts_at and p_at<w.starts_at+w.duration_minutes*interval '1 minute') then return false; end if;
  update public.webinar_room_entries set
    video_joined_at = case when p_playing then coalesce(video_joined_at,p_at) else video_joined_at end,
    video_failed_at = case when p_playing then null else p_at end,
    video_seconds = video_seconds + case when p_playing and video_failed_at is null and p_at-video_last_seen_at <= interval '90 seconds'
      then greatest(0,floor(extract(epoch from p_at-video_last_seen_at))::integer) else 0 end,
    video_last_seen_at = case when p_playing then p_at else video_last_seen_at end
    where id=p_entry and webinar_id=p_webinar and (video_last_seen_at is null or video_last_seen_at<p_at)
      and (video_failed_at is null or video_failed_at<p_at) returning * into e;
  if not found then return false; end if;
  if p_playing and e.registration_id is not null and e.video_seconds >= 300 then
    update public.webinar_registrations
      set attended=true, attended_minutes=e.video_seconds/60, attendance_source='room', attendance_marked_at=p_at
      where id=e.registration_id and webinar_id=p_webinar and phone_e164=e.phone_e164 and
      (attendance_source='room' or (attendance_source is null and attendance_marked_at is null))
      and attended_minutes is distinct from e.video_seconds/60;
  end if;
  return true;
end;
$$;

-- A guest may register later from another tab. Associate only the same
-- phone in this event, retaining any observed minutes but no prior event.
create function public.webinar_match_registration()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  e public.webinar_room_entries%rowtype;
begin
  update public.webinar_room_entries set registration_id=new.id
    where webinar_id=new.webinar_id and phone_e164=new.phone_e164 and registration_id is null
    returning * into e;
  if found and e.video_seconds>=300 and new.attendance_source is null and new.attendance_marked_at is null then
    update public.webinar_registrations
      set attended=true, attended_minutes=e.video_seconds/60, attendance_source='room', attendance_marked_at=e.video_last_seen_at
      where id=new.id;
  end if;
  return new;
end;
$$;
revoke execute on function public.webinar_match_registration() from public, anon, authenticated;
create trigger webinar_match_registration after insert on public.webinar_registrations
  for each row execute function public.webinar_match_registration();

-- Event-level counts avoid moving thousands of contact rows into the dashboard.
create function public.webinar_counts(p_ids text)
returns table(webinar_id uuid,registered bigint,attended bigint,texas bigint,reminders bigint,entered bigint,joined bigint,failed bigint)
language sql stable security invoker set search_path = '' as $$
select w.id, r.total, r.attended, r.texas, r.reminders, e.total, e.joined, e.failed
from public.webinars w
cross join lateral (select count(*) total,count(*) filter (where attended) attended,count(*) filter (where served='texas') texas,count(*) filter (where reminders_consent and reminders_opted_out_at is null) reminders
  from public.webinar_registrations r where r.webinar_id=w.id) r
cross join lateral (select count(*) total, count(video_joined_at) joined,count(video_failed_at) failed
  from public.webinar_room_entries e where e.webinar_id=w.id) e
where w.id in (select value::uuid from jsonb_array_elements_text(p_ids::jsonb));
$$;

-- Return only consented, unregistered walk-ins for the class and only while
-- the class follow-up window is open. STOP and late registrations win.
create function public.webinar_walkins(p_now timestamptz)
returns setof public.webinar_room_entries language plpgsql stable security invoker set search_path = '' as $$
begin
  return query select e.* from public.webinar_room_entries e
    join public.webinars w on w.id=e.webinar_id
    where e.followup_consent and e.followup_at is not null and e.registration_id is null and e.resolution is null
    and w.status='published' and w.live_room and w.starts_at >= p_now - interval '7 days'
    and w.starts_at + w.duration_minutes*interval '1 minute' <= p_now
    and not exists (select 1 from public.webinar_registrations r where r.webinar_id=e.webinar_id and r.phone_e164=e.phone_e164)
    and public.contact_opt_out(null,e.phone_e164) is null;
end;
$$;

-- The queue exposes no phone numbers. A staff member can retrieve a number
-- only after claiming the task and rechecking suppression. All actions audited.
create function public.webinar_tasks(p_now timestamptz,p_actor uuid default null)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  return (with q as materialized (select e.id,e.webinar_id,e.first_name,e.locale,e.followup_at,e.claimed_by,e.claimed_at,
      e.video_joined_at,e.video_failed_at,w.title_en,w.title_es
    from public.webinar_walkins(p_now) e join public.webinars w on w.id=e.webinar_id)
    select jsonb_build_object('open',count(*) filter (where claimed_by is null or claimed_at < p_now-interval '1 hour'),
      'claimed', count(*) filter (where claimed_by is not null and claimed_at >= p_now-interval '1 hour'),
      'tasks', coalesce((select jsonb_agg(to_jsonb(t)) from (select id, webinar_id, first_name, locale,followup_at,title_en,title_es,
          claimed_by=p_actor as mine, claimed_by is not null as claimed, video_joined_at is not null as joined,video_failed_at is not null as failed
        from q where p_actor is not null and (claimed_by is null or claimed_by=p_actor or claimed_at < p_now-interval '1 hour')
        order by (claimed_by=p_actor) desc nulls last,followup_at,id limit 50) t),'[]'::jsonb))
    from q);
end;
$$;

create function public.webinar_task_action(p_id uuid,p_actor uuid,p_action text,p_now timestamptz)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  e public.webinar_room_entries%rowtype;
  actor_name text;
begin
  select coalesce(handle,'team') into actor_name from public.staff_members
    where user_id=p_actor and active and role in ('admin','sales');
  if not found or p_action not in ('claim','open','sent','skipped','release') then return null; end if;
  select * into e from public.webinar_room_entries where id=p_id for update;
  if not found or e.resolution is not null or e.registration_id is not null or not e.followup_consent or e.followup_at is null
    or not exists (select 1 from public.webinars w where w.id=e.webinar_id and w.status='published' and w.live_room and w.starts_at >= p_now-interval '7 days'
      and w.starts_at + w.duration_minutes*interval '1 minute' <= p_now)
    or exists (select 1 from public.webinar_registrations r where r.webinar_id=e.webinar_id and r.phone_e164=e.phone_e164)
    or public.contact_opt_out(null,e.phone_e164) is not null then return null; end if;
  if p_action = 'claim' then
    if e.claimed_by is not null and e.claimed_by<>p_actor and e.claimed_at>=p_now-interval '1 hour' then return null; end if;
    update public.webinar_room_entries set claimed_by=p_actor, claimed_at=p_now where id=p_id;
  elsif e.claimed_by is distinct from p_actor then return null;
  elsif p_action='release' then
    update public.webinar_room_entries set claimed_by=null, claimed_at=null where id=p_id;
  elsif p_action in ('sent','skipped') then
    update public.webinar_room_entries set resolved_at=p_now,resolution=p_action where id=p_id;
  end if;
  insert into public.webinar_audit(webinar_id,kind,actor,actor_name,detail,at)
    values(e.webinar_id,'walkin_'||p_action,p_actor,actor_name,jsonb_build_object('entry',p_id),p_now);
  return jsonb_build_object('ok',true,'phone',case when p_action='open' then e.phone_e164 end);
end;
$$;
revoke execute on function public.webinar_enter(text), public.webinar_presence(uuid,uuid,timestamptz,boolean),
  public.webinar_counts(text), public.webinar_walkins(timestamptz), public.webinar_tasks(timestamptz,uuid),
  public.webinar_task_action(uuid,uuid,text,timestamptz) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.webinar_enter(text), public.webinar_presence(uuid,uuid,timestamptz,boolean),
  public.webinar_counts(text), public.webinar_walkins(timestamptz), public.webinar_tasks(timestamptz,uuid),
  public.webinar_task_action(uuid,uuid,text,timestamptz) to service_role;
  end if;
end
$$;
