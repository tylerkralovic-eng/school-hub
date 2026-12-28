-- More than one calendar: a work calendar, the grandparents' calendar… each its own private
-- link (the unguessable token is the credential, like families.calendar_token) and its own filter.
create table public.calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  token text not null unique default encode(gen_random_bytes(24), 'hex'),
  child_ids uuid[],                       -- null = every kid (and family-wide dates)
  include_todos boolean not null default true,
  include_appointments boolean not null default true,
  google_account text check (google_account is null or char_length(google_account) <= 254), -- opens Add in this Google account
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_fetched_at timestamptz             -- when a calendar app last picked it up
);
create index calendar_feeds_family on public.calendar_feeds(family_id);
alter table public.calendar_feeds enable row level security;
create policy calendar_feeds_all on public.calendar_feeds for all
  using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));
