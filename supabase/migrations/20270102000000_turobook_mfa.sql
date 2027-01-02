-- Two-step login (MFA). Optional for each account, but once someone has turned it on, a login that has only passed the
-- password step can no longer read or change anything. Safe to run more than once.

-- True when this login may use the account: it passed the code step, or the account has no authenticator.
create or replace function public.turobook_mfa_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status::text = 'verified');
$$;
revoke execute on function public.turobook_mfa_ok() from public, anon;
grant execute on function public.turobook_mfa_ok() to authenticated;

-- "restrictive": checked on top of the existing policies, never instead of them.
drop policy if exists "turobook mfa" on public.turobook_workspaces;
create policy "turobook mfa" on public.turobook_workspaces as restrictive for all to authenticated
  using ((select public.turobook_mfa_ok())) with check ((select public.turobook_mfa_ok()));
drop policy if exists "turobook mfa" on public.turobook_subscriptions;
create policy "turobook mfa" on public.turobook_subscriptions as restrictive for all to authenticated
  using ((select public.turobook_mfa_ok())) with check ((select public.turobook_mfa_ok()));
drop policy if exists "turobook mfa" on public.turobook_support_messages;
create policy "turobook mfa" on public.turobook_support_messages as restrictive for all to authenticated
  using ((select public.turobook_mfa_ok())) with check ((select public.turobook_mfa_ok()));

-- Admin powers (every admin policy and function uses this) need the code step too, once the admin has turned it on.
create or replace function public.turobook_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select (select public.turobook_mfa_ok()) and exists (
    select 1 from auth.users u join public.turobook_admins a on a.email = lower(u.email)
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null);
$$;
revoke execute on function public.turobook_is_admin() from public, anon;
grant execute on function public.turobook_is_admin() to authenticated;

-- Which accounts have it on (admins only).
create or replace function public.turobook_admin_mfa() returns table (owner uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.turobook_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return query select distinct w.owner from public.turobook_workspaces w join auth.mfa_factors f on f.user_id = w.owner where f.status::text = 'verified';
end $$;
revoke execute on function public.turobook_admin_mfa() from public, anon;
grant execute on function public.turobook_admin_mfa() to authenticated;

-- Lost phone: turns it off for one account and signs that account out everywhere. Only for an admin who logged in with a code.
create or replace function public.turobook_admin_reset_mfa(p_owner uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.turobook_is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  if coalesce((select auth.jwt()) ->> 'aal', 'aal1') <> 'aal2' then
    raise exception 'Turn on two-step login for your own account first, then try again.' using errcode = '42501';
  end if;
  if p_owner = (select auth.uid()) then raise exception 'Use Settings for your own account.' using errcode = '42501'; end if;
  if not exists (select 1 from public.turobook_workspaces w where w.owner = p_owner) then raise exception 'Account not found.' using errcode = 'P0002'; end if;
  delete from auth.mfa_factors f where f.user_id = p_owner;
  delete from auth.sessions s where s.user_id = p_owner;
end $$;
revoke execute on function public.turobook_admin_reset_mfa(uuid) from public, anon;
grant execute on function public.turobook_admin_reset_mfa(uuid) to authenticated;
