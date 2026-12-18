-- A signature assigns responsibility for follow-up only. It never starts work,
-- clears the cancellation window, approves letters, or changes billing.
-- The team_settings row is the round-robin lock. Keep a manual assignment
-- (including a deliberate decision to leave a file unassigned) intact.
create function public.assign_signed_client(p_client uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  settings public.team_settings%rowtype;
  previous public.client_assignments%rowtype;
  specialist public.staff_members%rowtype;
begin
  select * into settings from public.team_settings where id for update;
  if not exists (
    select 1 from public.service_agreements
    where user_id = p_client and signed_at is not null and cancelled_at is null
      and superseded_at is null and service_end_requested_at is null
  ) then return; end if;

  select * into previous from public.client_assignments where user_id = p_client for update;
  if previous.user_id is not null and (
    (previous.staff_user_id is null and not previous.auto)
    or exists (select 1 from public.staff_members
      where user_id = previous.staff_user_id and active and role in ('specialist', 'admin'))
  ) then return; end if;

  if settings.auto_assign then
    -- Only accepted staff accounts. Invitations never join the rotation.
    select s.* into specialist from public.staff_members s
    left join public.staff_members last_member on last_member.user_id = settings.last_auto_assigned
      and last_member.active and last_member.role = 'specialist'
    where s.active and s.role = 'specialist' and s.handle is not null and s.user_id <> p_client
    order by case when (s.invited_at, coalesce(s.handle, left(s.user_id::text,8)), s.user_id) >
      (last_member.invited_at, coalesce(last_member.handle, left(last_member.user_id::text,8)), last_member.user_id)
      then 0 else 1 end,
      s.invited_at, coalesce(s.handle, left(s.user_id::text,8)), s.user_id limit 1;
  end if;
  -- No eligible specialist: the admin's unassigned queue owns follow-up.
  -- Remove a stale owner, but do not manufacture an assignment or an audit.
  if specialist.user_id is not distinct from previous.staff_user_id then return; end if;
  if previous.user_id is null then
    insert into public.client_assignments(user_id,staff_user_id,auto)
      values(p_client,specialist.user_id,true) on conflict (user_id) do nothing;
    if not found then return; end if; -- manual assignment won the race
  else
    update public.client_assignments set staff_user_id = specialist.user_id,
      auto = true, assigned_by = null, assigned_at = now() where user_id = p_client;
  end if;
  if specialist.user_id is not null then
    update public.team_settings set last_auto_assigned = specialist.user_id where id;
  end if;
  insert into public.team_audit(kind,client_id,member,member_handle,detail)
    values('client_assigned',p_client,specialist.user_id,specialist.handle,
      jsonb_build_object('auto',true,'reason',case when specialist.user_id is null then 'awaiting_specialist'
        when previous.staff_user_id is null then 'signed_client' else 'owner_unavailable' end,
        'previous',previous.staff_user_id));
end;
$$;
revoke all on function public.assign_signed_client(uuid) from public, anon, authenticated;

-- Repair the existing queue and retry it as soon as a specialist joins or
-- returns, a case owner leaves their role, or the team enables auto-assign.
create function public.reconcile_signed_clients()
returns void language plpgsql security definer set search_path = '' as $$
declare client_id uuid;
begin
  perform 1 from public.team_settings where id for update;
  for client_id in
    select a.user_id from public.service_agreements a
    left join public.client_assignments ca on ca.user_id = a.user_id
    left join public.staff_members s on s.user_id = ca.staff_user_id and s.active and s.role in ('admin','specialist')
    where a.signed_at is not null and a.cancelled_at is null and a.superseded_at is null
      and a.service_end_requested_at is null and s.user_id is null
      and (ca.user_id is null or ca.auto or ca.staff_user_id is not null)
    order by a.signed_at, a.user_id
  loop
    perform public.assign_signed_client(client_id);
  end loop;
end;
$$;
revoke all on function public.reconcile_signed_clients() from public, anon, authenticated;

create function public.enrollment_owner_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.reconcile_signed_clients();
  return null;
end;
$$;
revoke all on function public.enrollment_owner_changed() from public, anon, authenticated;
create trigger signed_clients_auto_enabled after update of auto_assign on public.team_settings
  for each row when (new.auto_assign and not old.auto_assign)
  execute function public.enrollment_owner_changed();
create trigger signed_clients_member_joined after insert on public.staff_members
  for each row when (new.active and new.role = 'specialist')
  execute function public.enrollment_owner_changed();
create trigger signed_clients_member_changed after update of role, active on public.staff_members
  for each row when (new.role is distinct from old.role or new.active is distinct from old.active)
  execute function public.enrollment_owner_changed();

-- Called by the service role after profile onboarding. Use the verified
-- account phone. Lock the profile to serialize repeat sign-ins. A repeated
-- call must never convert another, older lost prospect on the same phone.
create function public.link_verified_enrollment(p_user uuid, p_phone text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  prospect public.prospects%rowtype;
  lead public.leads%rowtype;
  rep text;
  converted boolean := false;
begin
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' or not exists (
    select 1 from auth.users u where u.id = p_user and '+' || ltrim(u.phone, '+') = p_phone
  ) then return false; end if;
  perform 1 from public.profiles where id = p_user for update;
  if not found then return false; end if;
  select * into lead from public.leads where phone_e164 = p_phone for update;
  if lead.client_user_id is not null and lead.client_user_id <> p_user then return false; end if;

  select * into prospect from public.prospects
    where phone_e164 = p_phone and (converted_user_id is null or converted_user_id = p_user)
    order by (converted_user_id is not null) desc, (lost_at is null) desc, created_at desc, id
    limit 1 for update;
  if prospect.id is not null and prospect.converted_user_id is null then
    update public.prospects set converted_user_id = p_user, converted_at = now() where id = prospect.id;
    converted := true;
    insert into public.client_assignments (user_id,staff_user_id,auto)
      select p_user, s.user_id, true from public.staff_members s
      where s.user_id = prospect.assigned_to and s.active and s.role in ('admin','specialist')
      on conflict (user_id) do nothing;
    if found then
      insert into public.team_audit(kind,client_id,member,detail)
        values('client_assigned',p_user,prospect.assigned_to,jsonb_build_object('auto',true,'fromProspect',prospect.id));
    end if;
  end if;

  select handle into rep from public.staff_members
    where active and role in ('admin','sales') and handle = coalesce(lead.salesperson, prospect.salesperson);
  update public.profiles set
    referred_by = coalesce(referred_by, rep),
    referred_partner_id = coalesce(referred_partner_id, prospect.partner_id, lead.partner_id),
    highlevel_contact_id = coalesce(highlevel_contact_id, prospect.highlevel_contact_id)
    where id = p_user;
  update public.leads l set client_user_id = p_user,
    partner_id = coalesce(l.partner_id, p.referred_partner_id)
    from public.profiles p where p.id = p_user and l.id = lead.id;
  return converted;
end;
$$;
revoke all on function public.link_verified_enrollment(uuid,text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.link_verified_enrollment(uuid,text) to service_role;
  end if;
end;
$$;

-- The first touch is immutable. A returning client's current signup can
-- change independently. Never merge two different verified accounts.
create or replace function public.leads_from_signup()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  phone text;
  touch jsonb := jsonb_build_object('caseRef', new.case_ref);
  profile public.profiles%rowtype;
  rep text;
  first_signed timestamptz;
begin
  if new.user_id is null or (tg_op = 'UPDATE' and old.user_id is not null) then return null; end if;
  select '+' || ltrim(u.phone, '+') into phone from auth.users u where u.id = new.user_id;
  if phone is null or phone !~ '^\+[1-9][0-9]{7,14}$' then return null; end if;
  select * into profile from public.profiles where id = new.user_id;
  select handle into rep from public.staff_members where handle = profile.referred_by and active and role in ('admin','sales');
  select min(signed_at) into first_signed from public.service_agreements where user_id = new.user_id;
  if jsonb_typeof(new.attribution -> 'utm') = 'object' then touch := touch || jsonb_build_object('utm', new.attribution -> 'utm'); end if;
  if jsonb_typeof(new.attribution -> 'ad') = 'object' then touch := touch || jsonb_build_object('ad', new.attribution -> 'ad'); end if;
  insert into public.leads as l (phone_e164, locale, source, first_touch, signup_case_ref, client_user_id,
                                created_at, partner_id, salesperson, assigned_at, signed_at)
  values (phone, new.locale, 'signup_chat', touch, new.case_ref, new.user_id,
          new.started_at, profile.referred_partner_id, rep, case when rep is not null then now() end, first_signed)
  on conflict (phone_e164) do update set
    signup_case_ref = case when exists (select 1 from public.signup_cases c where c.case_ref = l.signup_case_ref
      and c.started_at > new.started_at) then l.signup_case_ref else new.case_ref end,
    client_user_id = new.user_id, locale = coalesce(l.locale, new.locale),
    partner_id = coalesce(l.partner_id, excluded.partner_id), salesperson = coalesce(l.salesperson, rep),
    assigned_at = coalesce(l.assigned_at, excluded.assigned_at), signed_at = coalesce(l.signed_at, first_signed)
    where l.client_user_id is null or l.client_user_id = new.user_id;
  return null;
end;
$$;

-- Support /onboarding invitations without a prospect or a chat reference.
-- Signing is the source of truth, even if the browser closes immediately.
create or replace function public.leads_from_agreement()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  phone text;
  profile public.profiles%rowtype;
  rep text;
begin
  if new.signed_at is null or (tg_op = 'UPDATE' and old.signed_at is not null) then return null; end if;
  -- Match the intake worker's lock order: rotation before lead ownership.
  perform public.assign_signed_client(new.user_id);
  select '+' || ltrim(u.phone, '+') into phone from auth.users u where u.id = new.user_id;
  select * into profile from public.profiles where id = new.user_id;
  select handle into rep from public.staff_members where handle = profile.referred_by and active and role in ('sales','admin');
  update public.leads l set signed_at = coalesce(l.signed_at, new.signed_at), client_user_id = new.user_id,
    partner_id = coalesce(l.partner_id, profile.referred_partner_id), salesperson = coalesce(l.salesperson,rep),
    assigned_at = coalesce(l.assigned_at, case when rep is not null then now() end)
  where l.client_user_id = new.user_id or (l.client_user_id is null and
    (l.phone_e164 = phone or l.prospect_id in (select id from public.prospects where converted_user_id = new.user_id)));
  if not found and profile.onboarded_at is not null and phone ~ '^\+[1-9][0-9]{7,14}$' then
    insert into public.leads(phone_e164, locale, source, first_touch, display_name, client_user_id, created_at,
                             signed_at, salesperson, assigned_at, partner_id)
      values(phone, profile.locale, case when profile.referred_partner_id is null then 'manual' else 'partner' end,
        jsonb_build_object('channel','onboarding'), nullif(left(btrim(new.signer_name),80),''), new.user_id,
        least(profile.onboarded_at,new.signed_at), new.signed_at, rep, case when rep is not null then now() end, profile.referred_partner_id)
    on conflict (phone_e164) do nothing;
  end if;
  update public.signup_cases set step = 'done'
    where case_ref = (select case_ref from public.signup_cases where user_id = new.user_id order by started_at desc limit 1)
      and step <> 'done';
  return null;
end;
$$;

select public.reconcile_signed_clients();
