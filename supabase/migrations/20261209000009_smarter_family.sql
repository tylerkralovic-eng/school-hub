-- Smarter inputs, appointments + coverage, rewards at home, sandbox families.

-- Appointments (doctor, dentist, a booked conference slot) are their own kind of event.
alter type public.item_category add value if not exists 'appointment';

-- To-dos: when to start showing / reminding (a few days before the deadline), and repeats.
alter table public.items add column if not exists start_at timestamptz;
alter table public.items add column if not exists repeat text check (repeat is null or repeat in ('daily', 'weekdays', 'weekly', 'biweekly', 'monthly'));
create index if not exists items_family_start_idx on public.items (family_id, start_at);

alter table public.extraction_candidates add column if not exists start_at timestamptz;
alter table public.extraction_candidates add column if not exists confirmed boolean not null default false;

-- Rewards at home: a day's points = school points, forfeited if home didn't go well, plus bonus.
alter table public.behavior_entries add column if not exists school_points int;
alter table public.behavior_entries add column if not exists home_ok boolean;
alter table public.behavior_entries add column if not exists bonus int not null default 0 check (bonus between -20 and 20);
update public.behavior_entries set school_points = points where school_points is null and (level_key is not null or count is not null);

-- Sandbox families exist to test setup; only they can be reset from the app.
alter table public.families add column if not exists sandbox boolean not null default false;

-- A parent's work email, for calendar invites ("I'm watching the kids Thursday").
alter table public.family_members add column if not exists work_email text check (work_email is null or char_length(work_email) <= 200);

-- People who help with the kids (grandparents, sitters). No account needed.
create table if not exists public.helpers (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  relation text check (relation is null or char_length(relation) <= 40),
  email text check (email is null or char_length(email) <= 200),
  phone text check (phone is null or char_length(phone) <= 30),
  created_at timestamptz not null default now()
);
create index if not exists helpers_family_idx on public.helpers (family_id);
alter table public.helpers enable row level security;
create policy helpers_all on public.helpers for all
  using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));

-- Who's going to an appointment, and who has the other kids.
create table if not exists public.item_plans (
  item_id uuid primary key references public.items(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  going text[] not null default '{}',          -- 'child:<id>' / 'member:<user id>'
  coverage text,                                -- null = not needed, 'member:<id>', 'helper:<id>'
  work_invite_sent_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.item_plans enable row level security;
create policy item_plans_all on public.item_plans for all
  using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));

-- "Can you watch the kids?" requests. Helpers answer through a private link (token).
create table if not exists public.helper_requests (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  helper_id uuid not null references public.helpers(id) on delete cascade,
  token text not null unique default encode(gen_random_bytes(18), 'hex'),
  status text not null default 'pending' check (status in ('pending', 'yes', 'no')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  responded_at timestamptz
);
create index if not exists helper_requests_item_idx on public.helper_requests (item_id);
alter table public.helper_requests enable row level security;
create policy helper_requests_all on public.helper_requests for all
  using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));

-- Rows must point inside their own family.
create or replace function public.check_item_family() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.items i where i.id = new.item_id and i.family_id = new.family_id) then
    raise exception 'item does not belong to family';
  end if;
  return new;
end $$;
create trigger item_plans_family before insert or update on public.item_plans for each row execute function public.check_item_family();
create trigger helper_requests_family before insert or update on public.helper_requests for each row execute function public.check_item_family();
create or replace function public.check_helper_family() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.helpers h where h.id = new.helper_id and h.family_id = new.family_id) then
    raise exception 'helper does not belong to family';
  end if;
  return new;
end $$;
create trigger helper_requests_helper before insert or update on public.helper_requests for each row execute function public.check_helper_family();
