-- Monitoring for the beta: who's an admin, when scheduled jobs last ran,
-- which problems were alerted, what AI costs, and when each parent was last
-- in the app. Server-only tables: RLS on with no policies (service role only).

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.app_admins enable row level security;

create table if not exists public.ops_heartbeats (
  job text primary key,
  last_run_at timestamptz not null default now(),
  last_ok_at timestamptz,
  result jsonb
);
alter table public.ops_heartbeats enable row level security;

create table if not exists public.ops_alerts (
  key text primary key,
  message text not null,
  first_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  last_sent_at timestamptz,
  resolved_at timestamptz
);
alter table public.ops_alerts enable row level security;

create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  family_id uuid not null references public.families(id) on delete cascade,
  document_id uuid references public.source_documents(id) on delete set null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_family_created on public.ai_usage (family_id, created_at desc);
create index if not exists ai_usage_created on public.ai_usage (created_at desc);
alter table public.ai_usage enable row level security;

alter table public.family_members add column if not exists last_seen_at timestamptz;
