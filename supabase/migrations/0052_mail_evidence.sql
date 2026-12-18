-- A provider submission is not proof of mailing. Only the new live send
-- path sets this bit. Never infer it from old provider ids (test keys also
-- issued ids). Reconcile historical Lob records individually before billing.
alter table public.letters add column mail_live boolean not null default false;
alter table public.letters add constraint letters_live_lob_only check (
  not mail_live or (mail_provider is not distinct from 'lob' and lob_id is not null and lob_id ~ '^ltr_.+')
);

-- The authenticated webhook records the event before promoting a live letter
-- to mailed. Staff may also explicitly confirm an office posting.
create function public.letter_posted(l public.letters, r public.attack_rounds)
returns boolean language sql stable set search_path = '' as $$
  select coalesce(l.round_id = r.id and l.user_id = r.user_id
    and l.status in ('mailed', 'delivered') and l.mailed_at <= now()
    and (
      (l.mail_provider = 'print' and r.mail_via = 'print' and r.sent_by is not null)
      or (l.mail_provider = 'lob' and l.mail_live and exists (
        select 1 from public.mail_events e where e.letter_id = l.id and e.user_id = l.user_id
          and e.provider = 'lob' and e.occurred_at <= now()
          and e.kind in ('mailed', 'in_transit', 'in_local_area', 'processed_for_delivery',
                         'pickup_available', 're_routed', 'delivered', 'returned_to_sender')
      ))
    ), false)
$$;

create function public.round_posted(r public.attack_rounds)
returns boolean language sql stable set search_path = '' as $$
  select r.mail_via is distinct from 'client'
    and exists (select 1 from public.letters l where l.round_id = r.id and l.remail_of is null)
    and not exists (select 1 from public.letters l where l.round_id = r.id
      and l.remail_of is null and not public.letter_posted(l, r))
    and exists (select 1 from public.letters l where l.round_id = r.id
      and public.letter_posted(l, r) and l.mail_status not in ('returned','undeliverable'))
$$;

create function public.request_posted(m public.mail_requests)
returns boolean language sql stable set search_path = '' as $$
  select m.letter_count > 0 and not exists (
    select 1 from unnest(m.letter_ids) x where not exists (
      select 1 from public.letters l join public.attack_rounds r on r.id = l.round_id
      where l.id = x and l.round_id = m.round_id and l.user_id = m.user_id
        and l.mail_provider = 'lob' and public.letter_posted(l, r)
    )
  )
$$;

create function public.mail_requests_verified()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'mailed' and old.status = 'requested' and not public.request_posted(new) then
    raise exception 'mail_requests: every letter needs confirmed live mailing evidence';
  end if;
  return new;
end;
$$;
create trigger mail_requests_verified before update on public.mail_requests
  for each row execute function public.mail_requests_verified();

-- Also apply to unplanned legacy charges, results (no round_id) and DIY
-- requests. The other triggers still enforce pricing, timing and the contract.
create function public.charges_verified_posting()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.unit = 'diy_period' then return new; end if;
  if new.unit = 'mailing' then
    if exists (select 1 from public.mail_requests m where m.id = new.mail_request_id
       and m.user_id = new.user_id and public.request_posted(m)) then return new; end if;
  elsif new.unit = 'results' then
    if not exists (
      select 1 from unnest(new.result_item_ids) x where not exists (
        select 1 from public.letter_items i join public.letters l on l.id = i.letter_id
          join public.attack_rounds r on r.id = l.round_id
          join public.service_agreements a on a.id = new.agreement_id
        where i.item_id = x and r.user_id = new.user_id and r.status in ('mailed','complete')
          and r.mailed_at > a.cancellation_deadline and r.mailed_at < new.work_date
          and public.letter_posted(l, r) and public.round_posted(r)
      )
    ) then return new; end if;
  elsif exists (select 1 from public.attack_rounds r where r.id = new.round_id
     and r.user_id = new.user_id and public.round_posted(r)) then
    return new;
  end if;
  raise exception 'charges: confirmed live mailing or a recorded staff posting is required';
end;
$$;
create trigger charges_verified_posting before insert on public.charges
  for each row execute function public.charges_verified_posting();

-- Preserve the audit trail. Suppress queued notices about old simulated work.
update public.outbound_messages o set status = 'cancelled', note = 'simulated_mail'
  where o.status = 'queued' and exists (
    select 1 from public.letters l join public.attack_rounds r on r.id = l.round_id
    where l.user_id = o.user_id and l.mail_provider = 'simulated'
      and o.dedupe_key in (
        'status:' || o.user_id || ':letters_mailed:r' || r.round_number,
        'status:' || o.user_id || ':letter_remailed:' || l.remail_of,
        'status:' || o.user_id || ':payment_method_needed:r' || r.round_number
      )
  );

revoke all on function public.mail_requests_verified() from public;
revoke all on function public.charges_verified_posting() from public;
