-- One incoming form, one transaction. Its delivery receipt, routing cursor,
-- prospect, Control thread and audit trail either all commit or all retry.
-- reentered_at is a request for human review, never a WhatsApp message or
-- permission. It does not alter the original first touch or stage history.
alter table public.leads add column reentered_at timestamptz;
-- 0027 allowed unowned household referrals. Unstaffed leads of any
-- source need the same state, without assigning a fake staff handle.
alter table public.prospects drop constraint prospects_salesperson_present;

-- Keep the sales inbox, prospect invitation permissions and conversion
-- attribution together when a lead changes hands.
create function public.sync_open_prospect_owner()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.prospects set salesperson = new.salesperson
  where id = new.prospect_id and lost_at is null and converted_user_id is null
    and salesperson is distinct from new.salesperson;
  return null;
end;
$$;
revoke all on function public.sync_open_prospect_owner() from public;
create trigger sync_open_prospect_owner after update of salesperson on public.leads
  for each row when (new.prospect_id is not null) execute function public.sync_open_prospect_owner();

-- Use staff_members only. staff_invitations do not identify accepted accounts.
-- Serialize the cursor with intake, claim in creation order and rotate in bulk.
-- No accepted owner means a visible unassigned lead, never a fictitious handle.
create function public.route_waiting_leads(p_at timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare
  cursor_id uuid;
  roster uuid[];
  handles text[];
  fallback text;
  pos integer;
  n integer;
  changed integer;
begin
  select last_sales_assigned into cursor_id from public.team_settings where id for update;
  select array_agg(user_id order by invited_at, handle), array_agg(handle order by invited_at, handle)
    into roster, handles from public.staff_members where active and role = 'sales' and handle is not null;
  select handle into fallback from public.staff_members where active and role = 'admin' and handle is not null
    order by invited_at, handle limit 1;
  pos := coalesce(array_position(roster, cursor_id), 0);
  n := coalesce(cardinality(roster), 0);
  with pending as (
    select id, created_at from public.leads l
    where l.signed_at is null and not exists (
      select 1 from public.staff_members s where s.active and s.role in ('sales','admin') and s.handle = l.salesperson
    ) and (l.salesperson is not null or n > 0 or fallback is not null)
      and (l.stage not in ('archived','closed_lost','not_interested') or
        l.reentered_at > l.stage_at or (l.stage = 'archived' and l.last_inbound_at > l.stage_at))
    order by created_at, id for update skip locked
  ), turns as (
    select id, case when n > 0 then handles[1 + (pos + row_number() over (order by created_at, id) - 1) % n]
      else fallback end as handle from pending
  ), assigned as (
    update public.leads l set salesperson = t.handle, assigned_at = case when t.handle is not null then p_at end
      from turns t where t.id = l.id returning l.id, l.prospect_id, l.salesperson
  )
  insert into public.team_audit(kind, prospect_id, member_handle, detail)
    select 'client_assigned', prospect_id, salesperson, jsonb_build_object('lead', id, 'auto', true,
      'how', case when n > 0 then 'round_robin' when fallback is not null then 'admin_fallback' else 'unassigned' end)
    from assigned;
  get diagnostics changed = row_count;
  if n > 0 and changed > 0 then
    update public.team_settings set last_sales_assigned = roster[1 + (pos + changed - 1) % n] where id;
  end if;
  return case when n = 0 and fallback is null then 0 else changed end;
end;
$$;

-- Input contains only parsed, allowlisted fields. The raw webhook is never
-- passed into the database. The receipt key is a digest, never a phone number.
create function public.receive_incoming_lead(p_input text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  x jsonb := p_input::jsonb;
  phone text := x->>'phone';
  contact text := x->>'contactId';
  delivery text := x->>'deliveryKey';
  requested_at timestamptz := (x->>'at')::timestamptz;
  touch jsonb := x->'touch';
  partner uuid := (x->'partner'->>'id')::uuid;
  partner_owner text;
  prev public.prospects%rowtype;
  prior public.leads%rowtype;
  settings public.team_settings%rowtype;
  rep public.staff_members%rowtype;
  specialist public.staff_members%rowtype;
  receipt public.webhook_receipts%rowtype;
  account uuid;
  prospect uuid;
  result text;
  how text;
  matched text := 'create';
  by_contact boolean;
begin
  select * into strict settings from public.team_settings where id for update;
  if delivery is not null then
    select * into receipt from public.webhook_receipts where source = 'highlevel' and delivery_key = delivery;
    if found then
      return jsonb_build_object('outcome',receipt.outcome,'duplicate',true,'prospectId',receipt.prospect_id);
    end if;
  end if;

  if x->>'waitlist' = 'true' then
    insert into public.waitlist(email, phone_e164, state, locale, source)
      values(x->>'email',phone,x->>'state','en','highlevel');
    result := 'waitlisted';
  else
    -- A contact changing phones needs manual verification. Never transfer
    -- consent, conversation identity or a different client's account by ID.
    if contact is not null and (
      exists(select 1 from public.prospects where highlevel_contact_id = contact and phone_e164 is distinct from phone)
      or exists(select 1 from public.profiles where highlevel_contact_id = contact and phone_e164 is distinct from phone)
    ) then return jsonb_build_object('outcome','identity_conflict'); end if;
    select * into prior from public.leads where phone_e164 = phone for update;
    select id into account from public.profiles where phone_e164 = phone limit 1;
    if account is null then
      select converted_user_id into account from public.prospects
        where converted_user_id is not null and highlevel_contact_id = contact;
    end if;
    if account is not null then
      update public.profiles set highlevel_contact_id = contact where id = account
        and contact is not null and highlevel_contact_id is null;
      result := 'existing_client';
    else
      select * into prev from public.prospects where phone_e164 = phone and converted_user_id is null and lost_at is null for update;
      by_contact := contact is not null and prev.highlevel_contact_id is not distinct from contact;
      if prev.id is not null then
        if by_contact or requested_at <= prev.created_at + make_interval(days => (x->>'dedupeDays')::int) then
          matched := 'update';
        else
          matched := 'replace';
          update public.prospects set lost_at = requested_at where id = prev.id;
          insert into public.team_audit(kind,prospect_id,detail)
            values ('prospect_updated',prev.id,'{"closed":true,"reason":"stale_returned"}');
        end if;
      end if;
      -- A previously lost HighLevel contact can return. Move that external
      -- association only to the same phone, never to a different identity.
      if contact is not null and (matched <> 'update' or prev.highlevel_contact_id is null) then
        update public.prospects set highlevel_contact_id = null
          where highlevel_contact_id = contact and phone_e164 = phone and lost_at is not null and converted_user_id is null;
      end if;
      -- Never award a later referrer credit for a person who already
      -- had a Control thread, even after the 90-day prospect reset.
      if prior.id is not null then
        partner := prior.partner_id;
      end if;
      if partner is not null then
        select salesperson into partner_owner from public.partners where id = partner and status = 'approved';
        if not found and prior.id is null then raise exception 'Partner unavailable'; end if;
      end if;
      -- Keep a current accepted owner before applying a new hint.
      select * into rep from public.staff_members where active and role in ('sales','admin')
        and handle in (prior.salesperson,prev.salesperson,x->>'hint',partner_owner)
        order by case handle when prior.salesperson then 0 when prev.salesperson then 1 when x->>'hint' then 2 else 3 end limit 1;
      if found then
        how := case rep.handle when prior.salesperson then 'current' when prev.salesperson then 'current'
          when x->>'hint' then 'highlevel' else 'partner' end;
      else
        select * into rep from public.staff_members where active and role = 'sales' and handle is not null
          order by (invited_at,handle) <= (select invited_at,handle from public.staff_members where user_id = settings.last_sales_assigned),
            invited_at,handle limit 1;
        if found then
          how := 'round_robin';
          update public.team_settings set last_sales_assigned = rep.user_id where id;
        else
          select * into rep from public.staff_members where active and role = 'admin' and handle is not null order by invited_at,handle limit 1;
          how := case when found then 'admin_fallback' else 'nobody' end;
        end if;
      end if;
      if matched = 'update' then
        prospect := prev.id;
        update public.prospects set last_touch_at = requested_at, source_detail = coalesce(source_detail,'{}'::jsonb) || jsonb_build_object('lastTouch',touch),
          email = coalesce(email,x->>'email'), highlevel_contact_id = coalesce(highlevel_contact_id,contact),
          consent_text = coalesce(consent_text,x->>'consentText'),
          consent_at = case when consent_text is null or consent_text = x->>'consentText' then coalesce(consent_at,(x->>'consentAt')::timestamptz) else consent_at end
          where id = prospect;
        insert into public.team_audit(kind, prospect_id, detail) values
          ('prospect_updated',prospect,jsonb_build_object('source',x->>'source','by',case when by_contact then 'contact_id' else 'phone' end));
        result := 'updated';
      else
        if settings.auto_assign then
          select * into specialist from public.staff_members where active and role = 'specialist' and handle is not null
            order by (invited_at,handle) <= (select invited_at,handle from public.staff_members where user_id = settings.last_auto_assigned),
              invited_at,handle limit 1;
        end if;
        insert into public.prospects(first_name,last_name,phone_e164,email,state,goal,salesperson,assigned_to,source,source_detail,
          highlevel_contact_id,partner_id,consent_text,consent_at,last_touch_at,created_at)
          values (x->>'firstName',x->>'lastName',phone,x->>'email',x->>'state',x->>'goal',rep.handle,specialist.user_id,
            x->>'source',jsonb_build_object('firstTouch',touch),contact,partner,x->>'consentText',(x->>'consentAt')::timestamptz,requested_at,requested_at)
          returning id into prospect;
        insert into public.team_audit(kind,prospect_id,member_handle,detail)
          values ('prospect_added',prospect,rep.handle,jsonb_build_object('source',x->>'source','salesperson',rep.handle,'how',how));
        if specialist.user_id is not null then
          update public.team_settings set last_auto_assigned = specialist.user_id where id;
          insert into public.team_audit(kind,prospect_id,member,member_handle,detail)
            values ('client_assigned',prospect,specialist.user_id,specialist.handle,'{"auto":true}');
        end if;
        result := 'created';
      end if;
      update public.leads set prospect_id = prospect, salesperson = rep.handle,
        assigned_at = case when rep.handle is null then null when rep.handle = prior.salesperson then coalesce(prior.assigned_at,requested_at) else requested_at end,
        reentered_at = case when prior.id is not null and prior.signed_at is null and
          (prior.stage in ('archived','closed_lost','not_interested') or matched = 'replace' or prior.created_at < requested_at - interval '90 days')
          then requested_at else reentered_at end
        where phone_e164 = phone;
    end if;
  end if;
  if delivery is not null then
    insert into public.webhook_receipts(source,delivery_key,outcome,prospect_id,dropped_fields)
      values('highlevel', delivery, result, prospect, array(select jsonb_array_elements_text(x->'dropped')));
  end if;
  return jsonb_build_object('outcome',result,'prospectId',prospect,'salesperson',rep.handle,'match',matched,'clientId',account);
end;
$$;

revoke all on function public.receive_incoming_lead(text), public.route_waiting_leads(timestamptz) from public, anon, authenticated;
do $$
begin
  if exists(select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.receive_incoming_lead(text), public.route_waiting_leads(timestamptz) to service_role;
  end if;
end;
$$;
