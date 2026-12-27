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
