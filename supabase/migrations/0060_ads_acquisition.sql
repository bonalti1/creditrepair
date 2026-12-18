-- Acquisition follows the first lead and first retained agreement for a
-- customer, independent of the selected reporting dates. The server only
-- sends aggregates to Ads Manager, never charge or agreement details.
create or replace function public.ads_acquisition(
  p_since timestamptz, p_as_of timestamptz, p_after uuid default null
)
returns table (
  id uuid, display_name text, created_at timestamptz, source text,
  first_touch jsonb, signed_at timestamptz, first_paid_at timestamptz,
  net_cents bigint, at_risk boolean, awaiting_payment boolean
)
language sql stable security invoker
set search_path = ''
as $$
  with candidates as (
    -- Include older customers whose first payment might be in the window.
    select l.* from public.leads l
    where p_since is not null and p_as_of is not null and (select public.staff_role()) = 'admin'
      and (p_after is null or l.id > p_after)
      and l.created_at <= p_as_of
      and (l.created_at >= p_since or l.client_user_id in (
        select c.user_id from public.charges c where c.charged_at between p_since and p_as_of
      ))
      and not exists (
        select from public.leads earlier
        where earlier.client_user_id = l.client_user_id
          and (earlier.created_at, earlier.id) < (l.created_at, l.id)
      )
  )
  select l.id, l.display_name, l.created_at, l.source, l.first_touch,
    a.signed_at, cash.first_paid, coalesce(cash.net, 0), coalesce(cash.risk, false),
    coalesce(a.signed_at is not null and cash.first_paid is null
      and a.cancelled_at is null and a.superseded_at is null
      and p_as_of < greatest(a.signed_at, a.cancellation_deadline) + interval '30 days', false)
  from candidates l
  left join lateral (
    -- A later upgrade from DIY is not a new acquisition.
    select s.id, s.signed_at, s.cancelled_at, s.superseded_at, s.cancellation_deadline, s.terms
    from public.service_agreements s
    where s.user_id = l.client_user_id and s.signed_at <= p_as_of
      and s.cancelled_within_window is not true
    order by s.signed_at, s.id limit 1
  ) a on a.signed_at >= l.created_at and coalesce(a.terms ->> 'serviceOption', 'full_service') = 'full_service'
    and coalesce(a.terms #>> '{plan,terms,type}', '') <> 'diy_subscription'
  left join lateral (
    select min(t.charged_at) filter (where t.amount > 0) as first_paid,
      sum(t.amount) as net, bool_or(t.risk) as risk
    from (
      select c.charged_at, c.amount_cents - c.credit_cents
        - case when r.completed_at <= p_as_of then r.amount_cents else 0 end
        - case when cb.status in ('accepted','lost') and cb.received_at <= p_as_of then cb.amount_cents else 0 end as amount,
        (cb.status = 'open' or (r.charge_id is not null and r.completed_at is null and r.failure_reason is null)) as risk
      from public.charges c
      left join public.refunds r on r.charge_id = c.id
      left join public.chargebacks cb on cb.charge_id = c.id
      where c.user_id = l.client_user_id and c.agreement_id = a.id
        and c.charged_at between a.signed_at and p_as_of
        and c.status in ('succeeded','refunded')
        and (c.status <> 'refunded' or r.completed_at is not null)
        and lower(btrim(c.gateway)) not in ('','demo','test','sandbox')
        and c.plan_type is distinct from 'diy_subscription'
        and c.amount_cents > c.credit_cents
    ) t
  ) cash on true
  where l.created_at >= p_since or cash.first_paid >= p_since
  order by l.id limit 500
$$;

revoke all on function public.ads_acquisition(timestamptz,timestamptz,uuid) from public;
grant execute on function public.ads_acquisition(timestamptz,timestamptz,uuid) to authenticated;

-- The launch readiness probe invokes the read function with null arguments.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ads_acquisition(timestamptz,timestamptz,uuid) to service_role;
  end if;
end
$$;
