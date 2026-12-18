-- Store the checked report, its canonical items and the corresponding evidence
-- as a unit. Existing rows predate this guarantee. Do not backfill from guesses.
alter table public.report_pulls add column reconciled boolean not null default false;

-- Only the service role calls this after validation. A second import must
-- recompute its diff if the report it compared against has changed.
create function public.apply_report_snapshot(p_user uuid, p_previous uuid, p_snapshot text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  body jsonb := p_snapshot::jsonb;
  incoming timestamptz := (body->>'pulledAt')::timestamptz;
  latest public.report_pulls%rowtype;
  pull uuid;
  expected integer;
  affected integer;
begin
  if p_user is null or incoming is null or incoming > clock_timestamp()
    or not coalesce(jsonb_typeof(body->'items') = 'array' and jsonb_array_length(body->'items') > 0, false) then
    raise exception 'invalid_report';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 53));
  select * into latest from public.report_pulls where user_id = p_user order by pulled_at desc limit 1;
  if latest.id is distinct from p_previous or latest.pulled_at >= incoming or latest.reconciled is false then
    raise exception 'report_baseline_changed';
  end if;

  insert into public.report_pulls (user_id, source, pulled_at, raw, import_summary, reconciled)
    values (p_user, body->>'source', incoming, body->'raw', body->'summary', true)
    returning id into pull;

  insert into public.report_items (user_id, fingerprint, bureau, category, name, furnisher, data,
                                   negative, status, first_seen_pull, last_seen_pull)
    select p_user, x.fingerprint, x.bureau, x.category, x.name, x.furnisher, x.data,
           x.negative, 'active', pull, pull
    from jsonb_to_recordset(body->'items') as x(fingerprint text, bureau text, category text,
      name text, furnisher jsonb, data jsonb, negative boolean)
    on conflict (user_id, fingerprint) do update
    set bureau = excluded.bureau, category = excluded.category, name = excluded.name,
        furnisher = excluded.furnisher, data = excluded.data, negative = excluded.negative,
        status = 'active', last_seen_pull = pull;

  update public.report_items i set status = 'deleted', deleted_detected_at = now()
    where i.user_id = p_user and i.last_seen_pull is distinct from pull
      and i.fingerprint in (select jsonb_array_elements_text(body->'deleted'));

  -- Reject a partial or contradictory change list instead of dropping proof.
  expected := jsonb_array_length(body->'deleted') + jsonb_array_length(body->'changed');
  insert into public.item_results (user_id, item_id, outcome, proof_pull_id)
    select p_user, i.id, changes.outcome, pull
    from (
      select jsonb_array_elements_text(body->'deleted') as fp, 'deleted'::text as outcome
      union all
      select jsonb_array_elements_text(body->'changed'), 'updated'
    ) changes join public.report_items i on i.user_id = p_user and i.fingerprint = changes.fp
    where (changes.outcome = 'deleted' and i.status = 'deleted')
       or (changes.outcome = 'updated' and i.last_seen_pull = pull);
  get diagnostics affected = row_count;
  if affected is distinct from expected then raise exception 'report_items_inconsistent'; end if;

  insert into public.events(user_id, kind, payload)
    values (p_user, 'report_imported', jsonb_build_object('pullId', pull, 'summary', body->'changes'));
  return pull;
end;
$$;
revoke execute on function public.apply_report_snapshot(uuid,uuid,text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.apply_report_snapshot(uuid,uuid,text) to service_role;
  end if;
end;
$$;
