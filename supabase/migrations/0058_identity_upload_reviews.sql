-- Intake writes a new object and timestamp for every upload. Only that
-- server-side path may bind identity records to a document review.
drop policy if exists "own documents" on public.identity_documents;
create policy "own documents" on public.identity_documents
  for select using (auth.uid() = user_id);

create or replace function public.identity_upload_reviews_ready()
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'identity_documents'
      and policyname = 'own documents' and cmd = 'SELECT'
  ) and not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'identity_documents'
      and cmd in ('ALL','INSERT','UPDATE','DELETE')
  );
$$;
revoke all on function public.identity_upload_reviews_ready() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.identity_upload_reviews_ready() to service_role;
  end if;
end $$;

-- Customer-entered legacy outcomes have no document or reviewer. They
-- cannot authorize another dispute. A reply may cover multiple items,
-- but can only count once for the same item.
alter table public.letter_items
  add column if not exists outcome_intake_id uuid references public.intake_documents(id) on delete set null,
  add column if not exists outcome_reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists outcome_replied_on date;

create unique index if not exists letter_items_one_reply_per_item
  on public.letter_items(outcome_intake_id, item_id)
  where outcome_intake_id is not null;
