-- Turobook admins, by email. Not exposed through the API (RLS on, no policies).
create table public.turobook_admins (email text primary key check (email = lower(email)), added_at timestamptz not null default now());
alter table public.turobook_admins enable row level security;
revoke all on public.turobook_admins from anon, authenticated;
insert into public.turobook_admins (email) values ('abahvictor760@gmail.com');

-- True when the signed-in user's CONFIRMED email is on the admin list.
create or replace function public.turobook_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join public.turobook_admins a on a.email = lower(u.email)
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null);
$$;
revoke execute on function public.turobook_is_admin() from public, anon;
grant execute on function public.turobook_is_admin() to authenticated;

-- Admins may READ every workspace (no insert/update/delete).
create policy "turobook admin read" on public.turobook_workspaces for select to authenticated using ((select public.turobook_is_admin()));

-- Admin list of Turobook accounts with record counts.
create or replace function public.turobook_admin_users()
returns table (owner uuid, email text, business_name text, signed_up timestamptz, last_sign_in timestamptz, updated_at timestamptz,
               transactions int, journals int, vehicles int, customers int, employees int, bytes int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.turobook_is_admin() then raise exception 'Not a Turobook admin' using errcode = '42501'; end if;
  return query
    select w.owner, u.email::text, coalesce(w.profile->>'businessName', ''), u.created_at, u.last_sign_in_at, w.updated_at,
      coalesce(jsonb_array_length(case when jsonb_typeof(w.data->'transactions') = 'array' then w.data->'transactions' end), 0),
      coalesce(jsonb_array_length(case when jsonb_typeof(w.data->'journals') = 'array' then w.data->'journals' end), 0),
      coalesce(jsonb_array_length(case when jsonb_typeof(w.data->'vehicles') = 'array' then w.data->'vehicles' end), 0),
      coalesce(jsonb_array_length(case when jsonb_typeof(w.data->'customers') = 'array' then w.data->'customers' end), 0),
      coalesce(jsonb_array_length(case when jsonb_typeof(w.data->'employees') = 'array' then w.data->'employees' end), 0),
      coalesce(pg_column_size(w.data), 0)
    from public.turobook_workspaces w join auth.users u on u.id = w.owner
    order by w.updated_at desc;
end $$;
revoke execute on function public.turobook_admin_users() from public, anon;
grant execute on function public.turobook_admin_users() to authenticated;
