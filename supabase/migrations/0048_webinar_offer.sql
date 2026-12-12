-- The webinar's «Fix my credit» button (docs/WEBINARS.md, «The Fix my credit
-- button»; docs/LIVE-FUNNEL.md, «From a class»).
--
--   webinar_offer_switches   The host's «Show the offer now» switch in the live
--                            console: each time it was turned on or off, by whom
--                            and when. The newest row is the current state.
--                            Append-only.
--   webinar_offer_taps       «Fix my credit» tapped (the button on /webinar/<slug>
--                            or the short link /webinar/<slug>/empezar), once per
--                            visitor per webinar. Privacy-safe: no IP, no browser,
--                            no name, no phone; only the SHA-256 of a random id
--                            kept in that browser (with the webinar's id), the
--                            phase (before, live, replay), the platform the link
--                            named, whether the offer was being shown and whether
--                            the person had registered. Append-only.
--
-- Who reads: every active member of staff (is_staff(): the console's counters,
-- like the webinars themselves). Anonymous visitors, clients and partners read
-- nothing: the public page asks the server for the switch's state. Who writes:
-- only the server, with the service role (the switch after
-- requireCapability('webinars.view'); a tap from the public route).

create table public.webinar_offer_switches (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars (id) on delete restrict,
  shown boolean not null,
  by_user uuid references auth.users (id) on delete set null,
  by_name text not null check (char_length(btrim(by_name)) between 1 and 80),
  at timestamptz not null default now()
);

create index webinar_offer_switches_webinar_idx on public.webinar_offer_switches (webinar_id, at desc);
alter table public.webinar_offer_switches enable row level security;
create policy "staff read offer switches" on public.webinar_offer_switches for select using (public.is_staff());
create trigger webinar_offer_switches_append_only before update or delete on public.webinar_offer_switches
  for each row execute function public.control_append_only();

create table public.webinar_offer_taps (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars (id) on delete restrict,
  visitor_hash text not null check (visitor_hash ~ '^[0-9a-f]{64}$'),
  phase text not null check (phase in ('before', 'live', 'replay')),
  platform text check (platform is null or platform ~ '^[a-z]{2,20}$'),
  offer_shown boolean not null default false,
  registered boolean not null default false,
  at timestamptz not null default now(),
  constraint webinar_offer_taps_once unique (webinar_id, visitor_hash)
);

create index webinar_offer_taps_webinar_idx on public.webinar_offer_taps (webinar_id, at);
alter table public.webinar_offer_taps enable row level security;
create policy "staff read offer taps" on public.webinar_offer_taps for select using (public.is_staff());
create trigger webinar_offer_taps_append_only before update or delete on public.webinar_offer_taps
  for each row execute function public.control_append_only();
