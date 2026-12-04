-- Email images kept with the email so every parent can see them in the app.
alter table public.source_documents add column if not exists image_paths text[] not null default '{}';

-- Server-only secrets the app generates for itself (push keys, scheduler token). No policies: service role only.
create table if not exists public.app_secrets (
  key text primary key,
  value text not null,
  created_at timestamptz not null default now()
);
alter table public.app_secrets enable row level security;
insert into public.app_secrets (key, value) values ('tick_token', encode(gen_random_bytes(32), 'hex')) on conflict (key) do nothing;

-- Web push subscriptions (one per device). Each parent manages their own.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique check (char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
create policy push_own on public.push_subscriptions for all
  using (user_id = auth.uid() and public.is_family_member(family_id))
  with check (user_id = auth.uid() and public.is_family_member(family_id));

-- Pick-up check-in reminder.
create table if not exists public.checkin_settings (
  family_id uuid primary key references public.families(id) on delete cascade,
  time time not null default '15:00',
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.checkin_settings enable row level security;
create policy checkin_settings_all on public.checkin_settings for all
  using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));

create table if not exists public.checkin_sent (
  family_id uuid not null references public.families(id) on delete cascade,
  day date not null,
  sent_at timestamptz not null default now(),
  primary key (family_id, day)
);
alter table public.checkin_sent enable row level security;
