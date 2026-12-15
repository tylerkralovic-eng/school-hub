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
