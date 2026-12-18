-- One aggregate for administrators. No participant, customer or staff identity,
-- message, provider URL, delivery identifier, or error text leaves this read.
create index if not exists ghl_received_ok on public.webhook_receipts (received_at desc) where outcome <> 'rejected';
create index if not exists integration_outbox_sent on public.integration_outbox (sent_at desc) where sent_at is not null;
create index if not exists live_comment_latest on public.live_comment_receipts (received_at desc);
create index if not exists live_replies_activity on public.live_replies (status, channel, created_at desc);
create index if not exists webinar_msg_activity on public.webinar_messages (status, created_at desc);
create index if not exists webinar_reg_activity on public.webinar_registrations (created_at desc);
create index if not exists webinar_join_activity on public.webinar_room_entries (video_joined_at desc) where video_joined_at is not null;
create index if not exists opt_activity on public.message_opt_outs (kind,channel,at desc);
create index if not exists partner_notes_latest on public.partner_team_notes (user_id,partner_id,created_at desc,id desc);
create index if not exists open_escalations on public.control_escalations (created_at,id) where resolved_at is null;

create function public.control_operations()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'inbound', (select max(received_at) from public.webhook_receipts where outcome <> 'rejected'),
    'rejected', (select count(*) from public.webhook_receipts where outcome='rejected' and received_at > now()-interval '24 hours'),
    'outbound', (select max(sent_at) from public.integration_outbox),
    'overdue', (select count(*) from public.integration_outbox where sent_at is null and gave_up_at is null and next_attempt_at < now()-interval '30 minutes'),
    'abandoned', (select count(*) from public.integration_outbox where gave_up_at is not null and sent_at is null),
    'comment', (select max(received_at) from public.live_comment_receipts),
    'keyword', (select max(created_at) from public.live_replies where status='sent' and channel='whatsapp'),
    'keywordErrors', (select count(*) from public.live_replies where status='failed' and channel='whatsapp' and created_at > now()-interval '24 hours'),
    'registration', (select max(created_at) from public.webinar_registrations),
    'highlevelReminder', (select max(sent_at) from public.webinar_messages where status='sent' and channel='whatsapp' and provider_ref='highlevel'),
    'directReminder', (select max(sent_at) from public.webinar_messages where status='sent' and channel='whatsapp' and provider_ref is distinct from 'highlevel'),
    'emailReminder', (select max(sent_at) from public.webinar_messages where status='sent' and channel='email'),
    'reminderErrors', (select count(*) from public.webinar_messages where created_at > now()-interval '24 hours' and
        (status='failed' or (status='sending' and created_at < now()-interval '15 minutes'))),
    'video', (select max(video_joined_at) from public.webinar_room_entries),
    'stop', (select max(at) from public.message_opt_outs where kind='opt_out' and channel='whatsapp'),
    'sales', (select count(*) from public.staff_members where active and role='sales' and handle is not null),
    'specialists', (select count(*) from public.staff_members where active and role='specialist' and handle is not null),
    'jobs', coalesce((select jsonb_object_agg(job, jsonb_build_object('okAt', last_ok_at, 'failed', last_error is not null))
      from public.cron_heartbeats where job in ('leads','highlevel','webinars','live','autopilot','billing','rounds','staff-digest')), '{}'::jsonb)
  )
$$;
revoke all on function public.control_operations() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname='service_role') then
    grant execute on function public.control_operations() to service_role;
  end if;
end $$;

-- Member connection only, preserving row policies. An unanswered note does
-- not vanish after 30 days. Read the newest per thread, not its transcript.
create function public.waiting_partner_notes(p_after uuid)
returns table(id uuid,user_id uuid,partner_id uuid,author_first_name text,created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select n.id,n.user_id,n.partner_id,n.author_first_name,n.created_at
  from (select distinct on (p.user_id,p.partner_id) p.*
        from public.partner_team_notes p order by p.user_id,p.partner_id,p.created_at desc,p.id desc) n
  where n.author_kind='partner' and (p_after is null or n.id > p_after) order by n.id limit 400
$$;
revoke all on function public.waiting_partner_notes(uuid) from public, anon;
grant execute on function public.waiting_partner_notes(uuid) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname='service_role') then
    grant execute on function public.waiting_partner_notes(uuid) to service_role;
  end if;
end $$;
