-- School Hub core schema.
-- Every family-owned table carries family_id and is protected by Row Level
-- Security: a signed-in user can only touch rows of families they belong to.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- enums
create type public.member_role as enum ('owner', 'parent');
create type public.item_kind as enum ('event', 'task', 'announcement');
create type public.item_category as enum (
  'general', 'closure', 'early_dismissal', 'supplies', 'permission_form',
  'payment', 'lunch', 'teacher_request', 'activity', 'reminder'
);
create type public.channel as enum ('upload', 'paste', 'share', 'gmail', 'sms', 'manual');
create type public.document_status as enum ('pending', 'processing', 'needs_review', 'done', 'failed', 'ignored');
create type public.candidate_status as enum ('pending', 'approved', 'rejected');

-- ---------------------------------------------------------------- families
create table public.families (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  timezone text not null default 'America/New_York',
  -- Secret used in the calendar subscription URL. Rotatable.
  calendar_token text not null default encode(gen_random_bytes(24), 'hex') unique,
  -- Raw source files older than this are purged by the retention job (null = keep).
  document_retention_days int check (document_retention_days is null or document_retention_days >= 7),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.family_members (
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.member_role not null default 'parent',
  display_name text not null check (char_length(display_name) between 1 and 60),
  email text not null,
  digest_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (family_id, user_id)
);
create index on public.family_members (user_id);

-- Is the current user a member of this family? SECURITY DEFINER avoids RLS
-- recursion on family_members. search_path pinned for safety.
create or replace function public.is_family_member(fid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.family_members m where m.family_id = fid and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_family_owner(fid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.family_members m
    where m.family_id = fid and m.user_id = auth.uid() and m.role = 'owner'
  );
$$;

create table public.family_invites (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  email text not null,
  token_hash text not null unique,
  invited_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- schools & children
create table public.schools (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  short_name text,
  created_at timestamptz not null default now()
);
create index on public.schools (family_id);

create table public.children (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  first_name text not null check (char_length(first_name) between 1 and 40),
  grade text,
  school_id uuid references public.schools(id) on delete set null,
  -- Other names the AI may see: nicknames, teacher names, classroom names.
  aliases text[] not null default '{}',
  color text not null default 'violet',
  created_at timestamptz not null default now()
);
create index on public.children (family_id);

-- School platforms the family uses (MySchoolBucks, Remind, ...). Family-reported;
-- describes how their information can reach School Hub, not a live connection.
create table public.family_platforms (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  platform_key text not null,
  child_ids uuid[] not null default '{}',
  notification_channels text[] not null default '{}', -- email | sms | push | app
  notes text,
  created_at timestamptz not null default now(),
  unique (family_id, platform_key)
);

-- Gmail sender rules: which senders count as school mail, and hints for matching.
create table public.sender_rules (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  pattern text not null check (char_length(pattern) between 3 and 200), -- email or @domain
  platform_key text,
  child_id uuid references public.children(id) on delete set null,
  school_id uuid references public.schools(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (family_id, pattern)
);

-- ---------------------------------------------------------------- ingestion
create table public.source_documents (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  batch_id uuid not null default gen_random_uuid(),
  channel public.channel not null,
  -- Provider-side identifier (Gmail message id, Twilio SID) for idempotent ingestion.
  origin_ref text,
  content_hash text not null,
  title text,
  sender text,
  platform_key text,
  mime_type text,
  storage_path text,
  text_content text,
  child_hint_id uuid references public.children(id) on delete set null,
  school_hint_id uuid references public.schools(id) on delete set null,
  received_at timestamptz not null default now(),
  submitted_by uuid references auth.users(id) on delete set null,
  status public.document_status not null default 'pending',
  error text,
  ai_summary text,
  is_school_related boolean,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.source_documents (family_id, created_at desc);
create index on public.source_documents (batch_id);
create unique index source_documents_origin_uq on public.source_documents (family_id, channel, origin_ref) where origin_ref is not null;
create unique index source_documents_hash_uq on public.source_documents (family_id, content_hash);

-- AI-extracted items awaiting parent review.
create table public.extraction_candidates (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  document_id uuid not null references public.source_documents(id) on delete cascade,
  position int not null default 0,
  kind public.item_kind not null,
  category public.item_category not null default 'general',
  title text not null,
  details text,
  child_id uuid references public.children(id) on delete set null,
  school_id uuid references public.schools(id) on delete set null,
  starts_at timestamptz,
  ends_at timestamptz,
  all_day boolean not null default false,
  due_at timestamptz,
  location text,
  amount_cents int,
  evidence text,
  needs_review boolean not null default false,
  review_reason text,
  duplicate_of uuid,
  status public.candidate_status not null default 'pending',
  created_at timestamptz not null default now()
);
create index on public.extraction_candidates (document_id);
create index on public.extraction_candidates (family_id, status);

-- ---------------------------------------------------------------- items
create table public.items (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  kind public.item_kind not null,
  category public.item_category not null default 'general',
  title text not null check (char_length(title) between 1 and 200),
  details text,
  child_id uuid references public.children(id) on delete set null,
  school_id uuid references public.schools(id) on delete set null,
  starts_at timestamptz,
  ends_at timestamptz,
  all_day boolean not null default false,
  due_at timestamptz,
  location text,
  amount_cents int,
  assignee_id uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  completed_by uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind <> 'event' or starts_at is not null)
);
create index on public.items (family_id, starts_at);
create index on public.items (family_id, due_at);
create index on public.items (family_id, created_at desc);

alter table public.extraction_candidates
  add constraint extraction_candidates_duplicate_fk foreign key (duplicate_of) references public.items(id) on delete set null;

-- Provenance: which source documents an item came from (several when merged).
create table public.item_sources (
  item_id uuid not null references public.items(id) on delete cascade,
  document_id uuid not null references public.source_documents(id) on delete cascade,
  family_id uuid not null references public.families(id) on delete cascade,
  evidence text,
  created_at timestamptz not null default now(),
  primary key (item_id, document_id)
);
create index on public.item_sources (document_id);

-- ---------------------------------------------------------------- integrations
-- Non-secret connection metadata, visible to family members.
create table public.gmail_connections (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  google_email text not null,
  status text not null default 'connected', -- connected | error | revoked
  last_sync_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  messages_seen int not null default 0,
  created_at timestamptz not null default now(),
  unique (family_id, user_id)
);

-- Secrets (encrypted OAuth refresh tokens). RLS on with NO policies:
-- only the server's service role can read or write.
create table public.integration_secrets (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  kind text not null,
  owner_ref uuid not null, -- e.g. gmail_connections.id
  ciphertext text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (kind, owner_ref)
);

-- Phone numbers allowed to text school messages into a family.
create table public.member_phones (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  phone_e164 text unique,              -- set once verified
  verification_code text,              -- user texts this code to School Hub
  code_expires_at timestamptz,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- Personal ingest tokens (iOS Shortcut / share). Only hashes are stored.
create table public.ingest_tokens (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null default 'iPhone Shortcut',
  token_hash text not null unique,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  family_id uuid references public.families(id) on delete cascade,
  user_id uuid,
  action text not null,
  target text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.audit_events (family_id, created_at desc);

-- ---------------------------------------------------------------- RLS
alter table public.families enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invites enable row level security;
alter table public.schools enable row level security;
alter table public.children enable row level security;
alter table public.family_platforms enable row level security;
alter table public.sender_rules enable row level security;
alter table public.source_documents enable row level security;
alter table public.extraction_candidates enable row level security;
alter table public.items enable row level security;
alter table public.item_sources enable row level security;
alter table public.gmail_connections enable row level security;
alter table public.integration_secrets enable row level security;
alter table public.member_phones enable row level security;
alter table public.ingest_tokens enable row level security;
alter table public.audit_events enable row level security;

create policy families_select on public.families for select using (public.is_family_member(id));
create policy families_update on public.families for update using (public.is_family_owner(id)) with check (public.is_family_owner(id));
create policy families_delete on public.families for delete using (public.is_family_owner(id));

create policy members_select on public.family_members for select using (public.is_family_member(family_id));
create policy members_update_self on public.family_members for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy members_delete on public.family_members for delete
  using (user_id = auth.uid() or public.is_family_owner(family_id));

create policy invites_select on public.family_invites for select using (public.is_family_member(family_id));
create policy invites_insert on public.family_invites for insert
  with check (public.is_family_member(family_id) and invited_by = auth.uid());
create policy invites_delete on public.family_invites for delete using (public.is_family_member(family_id));

-- Generic "family members have full access" policies.
do $$
declare t text;
begin
  foreach t in array array['schools','children','family_platforms','sender_rules','source_documents',
                           'extraction_candidates','items','item_sources']
  loop
    execute format('create policy %1$s_all on public.%1$s for all using (public.is_family_member(family_id)) with check (public.is_family_member(family_id))', t);
  end loop;
end $$;

create policy gmail_select on public.gmail_connections for select using (public.is_family_member(family_id));
create policy gmail_delete on public.gmail_connections for delete using (user_id = auth.uid());

create policy phones_select on public.member_phones for select using (public.is_family_member(family_id));
create policy phones_delete on public.member_phones for delete using (user_id = auth.uid());

create policy tokens_select on public.ingest_tokens for select using (user_id = auth.uid());
create policy tokens_delete on public.ingest_tokens for delete using (user_id = auth.uid());

create policy audit_select on public.audit_events for select using (public.is_family_member(family_id));
create policy audit_insert on public.audit_events for insert
  with check (public.is_family_member(family_id) and user_id = auth.uid());

-- Keep items.updated_at fresh.
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger items_touch before update on public.items for each row execute function public.touch_updated_at();

-- Items must reference children/schools of the same family (defense in depth).
create or replace function public.check_item_refs() returns trigger language plpgsql as $$
begin
  if new.child_id is not null and not exists (select 1 from public.children c where c.id = new.child_id and c.family_id = new.family_id) then
    raise exception 'child does not belong to family';
  end if;
  if new.school_id is not null and not exists (select 1 from public.schools s where s.id = new.school_id and s.family_id = new.family_id) then
    raise exception 'school does not belong to family';
  end if;
  return new;
end $$;
create trigger items_refs before insert or update on public.items for each row execute function public.check_item_refs();
create trigger candidates_refs before insert or update on public.extraction_candidates for each row execute function public.check_item_refs();

create or replace function public.check_child_school() returns trigger language plpgsql as $$
begin
  if new.school_id is not null and not exists (select 1 from public.schools s where s.id = new.school_id and s.family_id = new.family_id) then
    raise exception 'school does not belong to family';
  end if;
  return new;
end $$;
create trigger children_school before insert or update on public.children for each row execute function public.check_child_school();

-- Assignee must be a member of the family.
create or replace function public.check_item_assignee() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assignee_id is not null and not exists (
    select 1 from public.family_members m where m.family_id = new.family_id and m.user_id = new.assignee_id) then
    raise exception 'assignee is not a family member';
  end if;
  return new;
end $$;
create trigger items_assignee before insert or update on public.items for each row execute function public.check_item_assignee();

-- ---------------------------------------------------------------- RPCs
-- Create a family and make the caller its owner (atomic; avoids RLS chicken-and-egg).
create or replace function public.create_family(p_name text, p_timezone text, p_display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare fid uuid; uemail text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if exists (select 1 from family_members where user_id = auth.uid()) then
    raise exception 'already a member of a family';
  end if;
  select email into uemail from auth.users where id = auth.uid();
  insert into families (name, timezone, created_by) values (p_name, p_timezone, auth.uid()) returning id into fid;
  insert into family_members (family_id, user_id, role, display_name, email)
    values (fid, auth.uid(), 'owner', p_display_name, uemail);
  insert into audit_events (family_id, user_id, action) values (fid, auth.uid(), 'family.created');
  return fid;
end $$;

-- Accept an invite. Token is checked by hash; invite email must match the caller.
create or replace function public.accept_invite(p_token text, p_display_name text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare inv family_invites; uemail text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into inv from family_invites
    where token_hash = encode(digest(p_token, 'sha256'), 'hex') for update;
  if inv.id is null then raise exception 'invite not found'; end if;
  if inv.accepted_at is not null then raise exception 'invite already used'; end if;
  if inv.expires_at < now() then raise exception 'invite expired'; end if;
  select email into uemail from auth.users where id = auth.uid();
  if lower(uemail) <> lower(inv.email) then raise exception 'invite was sent to a different email address'; end if;
  if exists (select 1 from family_members where user_id = auth.uid()) then
    raise exception 'already a member of a family';
  end if;
  insert into family_members (family_id, user_id, role, display_name, email)
    values (inv.family_id, auth.uid(), 'parent', p_display_name, uemail);
  update family_invites set accepted_at = now(), accepted_by = auth.uid() where id = inv.id;
  insert into audit_events (family_id, user_id, action, target) values (inv.family_id, auth.uid(), 'invite.accepted', inv.email);
  return inv.family_id;
end $$;

-- Look up an invite's family name before accepting (no data beyond the name).
create or replace function public.invite_preview(p_token text)
returns table (family_name text, email text, expired boolean, used boolean)
language sql stable security definer set search_path = public, extensions as $$
  select f.name, i.email, i.expires_at < now(), i.accepted_at is not null
  from family_invites i join families f on f.id = i.family_id
  where i.token_hash = encode(digest(p_token, 'sha256'), 'hex');
$$;

revoke all on function public.create_family(text, text, text) from public, anon;
revoke all on function public.accept_invite(text, text) from public, anon;
revoke all on function public.invite_preview(text) from public, anon;
grant execute on function public.create_family(text, text, text) to authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;
grant execute on function public.invite_preview(text) to authenticated;

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 20971520,
        array['image/jpeg','image/png','image/webp','image/gif','application/pdf'])
on conflict (id) do nothing;

-- Objects live at {family_id}/{document_id}/{filename}.
create policy documents_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and public.is_family_member(((storage.foldername(name))[1])::uuid));
create policy documents_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.is_family_member(((storage.foldername(name))[1])::uuid));
create policy documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and public.is_family_member(((storage.foldername(name))[1])::uuid));

-- Provenance rows and candidates must point at documents/items of the same family.
create or replace function public.check_same_family_document() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.source_documents d where d.id = new.document_id and d.family_id = new.family_id) then
    raise exception 'document does not belong to family';
  end if;
  return new;
end $$;
create trigger item_sources_doc before insert or update on public.item_sources for each row execute function public.check_same_family_document();
create trigger candidates_doc before insert or update on public.extraction_candidates for each row execute function public.check_same_family_document();

create or replace function public.check_item_source_item() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.items i where i.id = new.item_id and i.family_id = new.family_id) then
    raise exception 'item does not belong to family';
  end if;
  return new;
end $$;
create trigger item_sources_item before insert or update on public.item_sources for each row execute function public.check_item_source_item();

-- Daily digest bookkeeping (one email per member per local day).
alter table public.family_members add column if not exists last_digest_on date;

-- Conversational onboarding: richer school info, family context, web-sourced documents.
alter type public.channel add value if not exists 'web';
alter table public.schools add column if not exists website text;
alter table public.schools add column if not exists calendar_url text;
alter table public.schools add column if not exists town text;
-- What the family told us (how they hear from school, pain points). Used to tailor prompts.
alter table public.families add column if not exists context jsonb not null default '{}';

-- Behavior / points tracking: each school's own system (stars, Skittles, …),
-- one entry per child per school day, and prizes to work toward.

create table public.tracking_systems (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  child_id uuid not null unique references public.children(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),         -- "Star chart"
  kind text not null check (kind in ('levels', 'count')),
  -- levels: best first: [{key,label,color,meaning,points}]
  levels jsonb not null default '[]',
  count_max int check (count_max is null or count_max between 1 and 20),  -- count: e.g. 3 Skittles
  count_unit text,                                                          -- "Skittles"
  check_in_time time,                                                       -- local, e.g. 14:30
  description text,                                                         -- what the parent said
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.behavior_entries (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  child_id uuid not null references public.children(id) on delete cascade,
  day date not null,
  level_key text,
  count int,
  points int not null default 0,
  note text check (note is null or char_length(note) <= 500),
  recorded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (child_id, day)
);
create index on public.behavior_entries (family_id, day);

create table public.rewards (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families(id) on delete cascade,
  child_id uuid not null references public.children(id) on delete cascade,
  horizon text not null check (horizon in ('week', 'big')),
  title text not null check (char_length(title) between 1 and 80),
  points_goal int not null check (points_goal between 1 and 100000),
  starts_on date not null default current_date,   -- big prizes count points from here
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.rewards (child_id);

alter table public.tracking_systems enable row level security;
alter table public.behavior_entries enable row level security;
alter table public.rewards enable row level security;
create policy tracking_systems_all on public.tracking_systems for all using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));
create policy behavior_entries_all on public.behavior_entries for all using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));
create policy rewards_all on public.rewards for all using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));

-- The child must belong to the row's family.
create or replace function public.check_child_family() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from public.children c where c.id = new.child_id and c.family_id = new.family_id) then
    raise exception 'child does not belong to family';
  end if;
  return new;
end $$;
create trigger tracking_systems_child before insert or update on public.tracking_systems for each row execute function public.check_child_family();
create trigger behavior_entries_child before insert or update on public.behavior_entries for each row execute function public.check_child_family();
create trigger rewards_child before insert or update on public.rewards for each row execute function public.check_child_family();
create trigger tracking_systems_touch before update on public.tracking_systems for each row execute function public.touch_updated_at();
create trigger behavior_entries_touch before update on public.behavior_entries for each row execute function public.touch_updated_at();

-- Points per count value (e.g. {"0": -2, "1": 1, "2": 2, "3": 3}) so a count
-- system can take points away on a rough day. Null = points equal the count.
alter table public.tracking_systems add column if not exists count_points jsonb;

-- Which mailbox an email came from, so "Open in Gmail" opens the right account.
alter table public.source_documents add column if not exists origin_account text;

-- Pairs a parent said are NOT duplicates, so the cleanup never suggests them again.
create table if not exists public.not_duplicates (
  family_id uuid not null references public.families(id) on delete cascade,
  item_a uuid not null references public.items(id) on delete cascade,
  item_b uuid not null references public.items(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (item_a, item_b)
);
alter table public.not_duplicates enable row level security;
create policy not_duplicates_all on public.not_duplicates for all using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));

-- Weekly family meeting: when it happens, and per-meeting picks (value of the week).
create table if not exists public.meeting_settings (
  family_id uuid primary key references public.families(id) on delete cascade,
  day smallint not null default 0 check (day between 0 and 6), -- 0 = Sunday
  time time not null default '19:00',
  duration_min smallint not null default 30 check (duration_min between 10 and 180),
  updated_at timestamptz not null default now()
);
alter table public.meeting_settings enable row level security;
create policy meeting_settings_all on public.meeting_settings for all
  using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));

create table if not exists public.family_meetings (
  family_id uuid not null references public.families(id) on delete cascade,
  meeting_date date not null,
  value_key text not null check (char_length(value_key) <= 40),
  created_at timestamptz not null default now(),
  primary key (family_id, meeting_date)
);
alter table public.family_meetings enable row level security;
create policy family_meetings_all on public.family_meetings for all
  using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));

-- Items generated by the app on a schedule (e.g. 'family_meeting'); one per start time.
alter table public.items add column if not exists series text check (series is null or char_length(series) <= 40);
create unique index if not exists items_series_start on public.items (family_id, series, starts_at) where series is not null;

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

-- Opt-in: also look for appointment confirmations/reminders in this mailbox.
alter table public.gmail_connections add column if not exists scan_appointments boolean not null default false;

-- To-dos: a parent can star what matters most; voluntary asks (drives,
-- fundraisers, dress-up days) are marked optional so they never crowd
-- "Needs action".
alter table public.items add column if not exists priority boolean not null default false;
alter table public.items add column if not exists optional boolean not null default false;
alter table public.extraction_candidates add column if not exists optional boolean not null default false;

-- Backfill: obvious voluntary asks among open items.
update public.items set optional = true
where completed_at is null and optional = false and category <> 'appointment'
  and (title ~* '\m(optional|voluntary|donat\w*|drive|fundraiser|wish ?list|spirit (night|week|day))\M'
       or coalesce(details, '') ~* '\m(optional|voluntary|participation is voluntary|if you would like|if you''d like)\M');

-- To-dos show up as soon as they arrive, up to 30 days before the deadline.
update public.items set start_at = due_at - interval '30 days'
where kind = 'task' and completed_at is null and due_at is not null and repeat is null;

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

-- "Continue with Google": find the existing login for an email the way Gmail sees it.
-- Gmail ignores dots and anything after "+", so first.last@gmail.com and firstlast@gmail.com
-- are the same inbox. Exact match wins; test logins (+test…) are never matched by equivalence.
-- Server only: no grants to anon/authenticated (it reads auth.users).
create or replace function public.login_for_email(p_email text)
returns table (user_id uuid, email text)
language sql
security definer
set search_path = ''
stable
as $$
  with target as (
    select lower(trim(p_email)) as e,
           split_part(lower(trim(p_email)), '@', 2) as dom
  ), norm as (
    select e, dom,
           case when dom in ('gmail.com', 'googlemail.com')
                then replace(split_part(split_part(e, '@', 1), '+', 1), '.', '') || '@gmail.com'
                else e end as key
    from target
  )
  select u.id, u.email::text
  from auth.users u, norm
  where lower(u.email) = norm.e
     or (norm.dom in ('gmail.com', 'googlemail.com')
         and split_part(lower(u.email), '@', 2) in ('gmail.com', 'googlemail.com')
         and position('+' in split_part(lower(u.email), '@', 1)) = 0
         and replace(split_part(lower(u.email), '@', 1), '.', '') || '@gmail.com' = norm.key)
  order by (lower(u.email) = norm.e) desc, u.created_at asc
  limit 1
$$;

revoke all on function public.login_for_email(text) from public, anon, authenticated;
grant execute on function public.login_for_email(text) to service_role;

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
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_fetched_at timestamptz             -- when a calendar app last picked it up
);
create index calendar_feeds_family on public.calendar_feeds(family_id);
alter table public.calendar_feeds enable row level security;
create policy calendar_feeds_all on public.calendar_feeds for all
  using (public.is_family_member(family_id)) with check (public.is_family_member(family_id));

