-- Keep estimates, late scans and returned letters aligned with rounds/timing.ts.
-- The partner projection retains the consent, terms and disclosure checks
-- from 0028. Test mail must not show up as work or inflate either count.
create function public.round_response_window_end(p_round uuid, p_mailed_at timestamptz)
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select case when p_mailed_at is null then null else
    coalesce(max(case
      when lt.mail_class in ('certified', 'certified_return_receipt') and lt.delivered_at is not null
        then greatest(lt.delivered_at, coalesce(lt.mailed_at, p_mailed_at))
      else greatest(coalesce(lt.mailed_at, p_mailed_at) + interval '5 days', lt.delivered_at)
    end), p_mailed_at + interval '5 days') + interval '30 days'
    end
  from public.letters lt
  where lt.round_id = p_round
    and lt.status in ('mailed', 'delivered')
    and lt.mail_status not in ('returned', 'undeliverable')
    and lt.mail_provider is distinct from 'simulated'
    and (lt.mail_provider is distinct from 'lob' or (lt.mail_live and lt.mailed_at is not null));
$$;

revoke all on function public.round_response_window_end(uuid, timestamptz) from public, anon;
grant execute on function public.round_response_window_end(uuid, timestamptz) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.round_response_window_end(uuid, timestamptz) to service_role;
  end if;
end;
$$;

create or replace function public.round_next_due(p_round uuid, p_mailed_at timestamptz)
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  with w as (select public.round_response_window_end(p_round, p_mailed_at) as window_end)
  select greatest(w.window_end, least(w.window_end + interval '5 days', p_mailed_at + interval '45 days'))
  from w;
$$;

update public.attack_rounds r
   set next_round_due_at = public.round_next_due(r.id, r.mailed_at)
 where r.status = 'mailed' and r.mailed_at is not null
   and r.next_round_due_at is distinct from public.round_next_due(r.id, r.mailed_at);

create or replace function public.partner_progress_rows(p_partner uuid, p_client uuid)
returns table (
  client_id uuid,
  display_name text,
  level text,
  how text,
  shared_at timestamptz,
  goal text,
  agreement_signed_at timestamptz,
  work_starts_at timestamptz,
  service_ended_at timestamptz,
  documents_complete_at timestamptz,
  review_finished_at timestamptz,
  rounds jsonb,
  disputing_count integer,
  no_longer_reported_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with latest as (
    select distinct on (c.user_id) c.user_id, c.level, c.how, c.seq
    from public.partner_share_consents c
    where c.partner_id = p_partner and (p_client is null or c.user_id = p_client)
      and (auth.uid() is null or (p_partner = public.partner_id() and public.partner_terms_ok()))
    order by c.user_id, c.seq desc
  ),
  sharing as (
    select l.*,
      (select min(c2.created_at) from public.partner_share_consents c2
        where c2.user_id = l.user_id and c2.partner_id = p_partner
          and c2.seq > coalesce((select max(c3.seq) from public.partner_share_consents c3
                                 where c3.user_id = l.user_id and c3.partner_id = p_partner and c3.level = 'none'), 0)
      ) as since
    from latest l
    join public.partners p on p.id = p_partner and p.status = 'approved'
    where l.level <> 'none'
  ),
  visible_rounds as (
    select r.id, r.user_id, r.round_number, r.mailed_at
    from public.attack_rounds r
    join sharing s on s.user_id = r.user_id
    where r.status in ('mailed', 'complete') and r.mailed_at is not null
      and not exists (
        select 1 from public.letters l
        where l.round_id = r.id and l.remail_of is null and l.status <> 'draft'
          and (l.mail_provider = 'simulated'
            or (l.mail_provider = 'lob' and (not l.mail_live or l.status not in ('mailed','delivered') or l.mailed_at is null)))
      )
  )
  select
    s.user_id,
    btrim(pr.full_name),
    s.level,
    s.how,
    s.since,
    case when pr.goal in ('mortgage', 'auto', 'card', 'general') then pr.goal else null end,
    a.signed_at,
    case when a.signed_at is not null and a.cancelled_at is null then a.cancellation_deadline else null end,
    coalesce(a.cancelled_at, a.service_end_requested_at),
    (select max(d.first_at) from (
        select min(i.uploaded_at) as first_at from public.identity_documents i
        where i.user_id = s.user_id and i.kind in ('government_id', 'proof_of_address') group by i.kind
      ) d having count(*) = 2),
    (select case when count(*) > 0 and count(f.item_id) = count(*) then max(coalesce(f.attested_at, f.created_at)) else null end
       from public.report_items ri
       left join lateral (
         select fl.item_id, fl.attested_at, fl.created_at from public.item_flags fl
         where fl.item_id = ri.id order by fl.created_at desc limit 1
       ) f on true
       where ri.user_id = s.user_id and ri.status = 'active'),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'number', r.round_number,
        'mailed_at', r.mailed_at,
        'answer_due_at', public.round_response_window_end(r.id, r.mailed_at),
        'next_round_at', public.round_next_due(r.id, r.mailed_at)
      ) order by r.round_number)
      from visible_rounds r where r.user_id = s.user_id
    ), '[]'::jsonb),
    case when s.level = 'summary' then (
      select count(distinct li.item_id)::integer
      from public.letter_items li
      join public.letters lt on lt.id = li.letter_id
      where lt.status in ('mailed', 'delivered') and lt.round_id = (
        select r.id from visible_rounds r where r.user_id = s.user_id
        order by r.round_number desc limit 1
      )
    ) else null end,
    case when s.level = 'summary' then (
      select count(distinct li.item_id)::integer
      from public.letter_items li
      join public.letters lt on lt.id = li.letter_id
      join visible_rounds r on r.id = lt.round_id
      join public.report_items ri on ri.id = li.item_id
      where lt.status in ('mailed', 'delivered') and lt.user_id = s.user_id and ri.status = 'deleted'
    ) else null end
  from sharing s
  join public.profiles pr on pr.id = s.user_id
  left join lateral (
    select sa.signed_at, sa.cancellation_deadline, sa.cancelled_at, sa.service_end_requested_at
    from public.service_agreements sa where sa.user_id = s.user_id
    order by sa.created_at desc limit 1
  ) a on true
  order by s.since desc;
$$;
