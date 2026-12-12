-- The Lead Audit and the one-click credit report import (docs/LIVE-FUNNEL.md,
-- docs/LIVE-FUNNEL.md "The Lead Audit", docs/FULFILLMENT.md "Importing a
-- credit report"). A sales tool and a fulfillment tool, both read-only on
-- the credit record: neither writes what a person said about an item.
--
-- What it adds:
--   live_reviews.scores  The per-bureau scores of a /live upload, kept apart
--                        from the reading (which drops them, migration 0043)
--                        only for the Lead Audit's plain snapshot. Deleted
--                        with the review.
--   lead_audits          One Lead Audit: a lead's (from their /live review)
--                        or a client's (from their newest report). The
--                        audit as it was generated (a frozen snapshot, never
--                        recomputed), its language, its private expiring
--                        link (only the token's SHA-256), and what happened
--                        to it: sent (email or a WhatsApp message the
--                        teammate copied), opened. A lead's audit is deleted
--                        with their review (30 days if they do not sign up).
--   lead_audit_events    The timeline facts: generated, sent by email,
--                        WhatsApp message copied, opened. No credit data, so
--                        whoever sees the lead (sales included) or the
--                        client sees them.
--   report_imports       Each «Import Credit Report» run: the provider
--                        (IdentityIQ, SmartCredit, an upload, the demo), the
--                        result (succeeded, waiting for partner access,
--                        failed with its reason), the items found, what
--                        changed against the report before, and the audit it
--                        generated, if any.
--
-- Who writes: only the server (service role), after the route checked the
-- member's capability (reviews.video for a lead's audit, reports.import for a
-- client's audit and the imports). Nobody gets an insert, update or delete
-- policy. Who reads: a lead's audit, administrators and specialists (like the
-- review it comes from); a client's audit and their imports, whoever sees the
-- case (staff_can_see_case: never sales). The person the audit is for opens
-- it only through its private link, which the server reads with the service
-- role. A client, a partner and anon read nothing here.

-- ── The scores of a /live upload ────────────────────────────────────────

alter table public.live_reviews
  add column scores jsonb check (scores is null or (jsonb_typeof(scores) = 'object' and octet_length(scores::text) <= 400));

alter table public.live_reviews drop constraint live_reviews_deleted_is_empty;
alter table public.live_reviews add constraint live_reviews_deleted_is_empty
  check (deleted_at is null or (raw is null and overview is null and scores is null));

-- ── The Lead Audit ──────────────────────────────────────────────────────

create table public.lead_audits (
  id uuid primary key default gen_random_uuid(),
  -- A lead's audit (from their /live review) or a client's (from their report): one of the two.
  lead_id uuid references public.leads (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  review_id uuid references public.live_reviews (id) on delete set null,
  locale text not null check (locale in ('en', 'es')),
  -- The audit as generated (src/lib/audits/leadAudit.ts LeadAuditView). Never recomputed.
  snapshot jsonb check (snapshot is null or (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 400000)),
  -- The link is /auditoria/<token>; only its SHA-256 is kept. Replaced each time it is sent.
  token_hash text unique check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_by_name text not null check (char_length(btrim(created_by_name)) between 1 and 80),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  sent_via text[] not null default '{}' check (sent_via <@ array['email', 'whatsapp']::text[]),
  opened_at timestamptz,
  deleted_at timestamptz,
  constraint lead_audits_subject check ((lead_id is null) <> (user_id is null)),
  constraint lead_audits_deleted_is_empty check (deleted_at is null or (snapshot is null and token_hash is null))
);

create index lead_audits_lead_idx on public.lead_audits (lead_id, created_at desc) where lead_id is not null;
create index lead_audits_user_idx on public.lead_audits (user_id, created_at desc) where user_id is not null;

alter table public.lead_audits enable row level security;

create policy "staff read lead audits" on public.lead_audits
  for select using (
    (lead_id is not null and coalesce(public.staff_role() in ('admin', 'specialist'), false))
    or (user_id is not null and public.staff_can_see_case(user_id))
  );

-- Who it is for and when it was made never change; what happened to it only moves forward.
create function public.lead_audits_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if (old.lead_id is not null and exists (select 1 from public.leads l where l.id = old.lead_id))
       or (old.user_id is not null and exists (select 1 from auth.users u where u.id = old.user_id)) then
      raise exception 'lead_audits: an audit is marked deleted, never removed';
    end if;
    return old;
  end if;
  if new.lead_id is distinct from old.lead_id or new.user_id is distinct from old.user_id
     or new.created_at <> old.created_at or new.locale <> old.locale then
    raise exception 'lead_audits: who it is for, its language and when it was made never change';
  end if;
  if old.snapshot is not null and new.snapshot is not null and new.snapshot <> old.snapshot then
    raise exception 'lead_audits: an audit is kept as it was generated';
  end if;
  if old.deleted_at is not null and (new.token_hash is not null or new.snapshot is not null) then
    raise exception 'lead_audits: a deleted audit has no link and no content';
  end if;
  if old.sent_at is not null then new.sent_at := old.sent_at; end if;
  if old.opened_at is not null then new.opened_at := old.opened_at; end if;
  if old.deleted_at is not null then new.deleted_at := old.deleted_at; end if;
  return new;
end;
$$;

create trigger lead_audits_guard
  before update or delete on public.lead_audits
  for each row execute function public.lead_audits_guard();

-- ── The timeline facts ──────────────────────────────────────────────────

create table public.lead_audit_events (
  id uuid primary key default gen_random_uuid(),
  audit_id uuid not null references public.lead_audits (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  kind text not null check (kind in ('generated', 'sent_email', 'whatsapp_copied', 'opened')),
  locale text not null check (locale in ('en', 'es')),
  by_name text check (by_name is null or char_length(btrim(by_name)) between 1 and 80),
  at timestamptz not null default now(),
  constraint lead_audit_events_subject check ((lead_id is null) <> (user_id is null))
);

create index lead_audit_events_lead_idx on public.lead_audit_events (lead_id, at) where lead_id is not null;
create index lead_audit_events_user_idx on public.lead_audit_events (user_id, at) where user_id is not null;

alter table public.lead_audit_events enable row level security;

create policy "staff read lead audit events" on public.lead_audit_events
  for select using (
    (lead_id is not null and (public.staff_can_see_lead_id(lead_id) or coalesce(public.staff_role() in ('admin', 'specialist'), false)))
    or (user_id is not null and public.staff_can_see_client(user_id))
  );

-- A fact is never changed (it goes only with its lead, client or audit).
create trigger lead_audit_events_no_update
  before update on public.lead_audit_events
  for each row execute function public.control_append_only();

-- ── «Import Credit Report» runs ─────────────────────────────────────────

create table public.report_imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null check (provider in ('identityiq', 'smartcredit', 'upload', 'demo')),
  status text not null check (status in ('succeeded', 'waiting_partner', 'failed')),
  reason text check (reason is null or char_length(reason) between 1 and 300),
  item_count integer check (item_count is null or item_count between 0 and 5000),
  added_count integer check (added_count is null or added_count between 0 and 5000),
  removed_count integer check (removed_count is null or removed_count between 0 and 5000),
  changed_count integer check (changed_count is null or changed_count between 0 and 5000),
  pull_id uuid references public.report_pulls (id) on delete set null,
  auto_audit boolean not null default false,
  audit_id uuid references public.lead_audits (id) on delete set null,
  by_user uuid references auth.users (id) on delete set null,
  by_name text not null check (char_length(btrim(by_name)) between 1 and 80),
  created_at timestamptz not null default now(),
  constraint report_imports_reason check ((status = 'succeeded') = (reason is null))
);

create index report_imports_user_idx on public.report_imports (user_id, created_at desc);

alter table public.report_imports enable row level security;

create policy "staff read report imports" on public.report_imports
  for select using (public.staff_can_see_case(user_id));

-- A run is a record: only the audit it generated is added afterwards, once.
create function public.report_imports_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from auth.users u where u.id = old.user_id) then
      raise exception 'report_imports: an import run is kept';
    end if;
    return old;
  end if;
  if (to_jsonb(new) - 'audit_id' - 'pull_id') <> (to_jsonb(old) - 'audit_id' - 'pull_id') then
    raise exception 'report_imports: an import run is kept as it was';
  end if;
  if old.audit_id is not null and new.audit_id is distinct from old.audit_id and new.audit_id is not null then
    raise exception 'report_imports: the audit of a run is set once';
  end if;
  if old.pull_id is not null and new.pull_id is not null and new.pull_id <> old.pull_id then
    raise exception 'report_imports: the report of a run is set once';
  end if;
  return new;
end;
$$;

create trigger report_imports_guard
  before update or delete on public.report_imports
  for each row execute function public.report_imports_guard();
