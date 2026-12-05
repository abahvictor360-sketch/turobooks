-- Lets a Turobook admin enter Stripe keys from the Admin page. NOT YET APPLIED: review, then apply (see docs/billing.md).
-- Secrets live in Supabase Vault (encrypted at rest); non-secret Stripe ids live in turobook_stripe_state. Neither is reachable
-- from the browser: only the Edge Functions, using the service role, can read or write them.

create table public.turobook_stripe_state (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
comment on table public.turobook_stripe_state is 'Turobook: non-secret Stripe setup state (account, webhook endpoint id, portal configuration, product ids). Service role only.';
alter table public.turobook_stripe_state enable row level security;           -- no policies: nobody but the service role
revoke all on public.turobook_stripe_state from anon, authenticated;

-- Only these two secrets can be stored through these helpers.
create or replace function public.turobook_secret_set(p_name text, p_value text) returns void
language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if p_name not in ('stripe_secret_key', 'stripe_webhook_secret') then raise exception 'unknown secret'; end if;
  select id into sid from vault.secrets where name = p_name;
  if sid is null then perform vault.create_secret(p_value, p_name, 'Turobook Stripe'); else perform vault.update_secret(sid, p_value); end if;
end $$;

create or replace function public.turobook_secret_get(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if p_name not in ('stripe_secret_key', 'stripe_webhook_secret') then raise exception 'unknown secret'; end if;
  select decrypted_secret into v from vault.decrypted_secrets where name = p_name;
  return v;
end $$;

create or replace function public.turobook_secret_delete(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_name not in ('stripe_secret_key', 'stripe_webhook_secret') then raise exception 'unknown secret'; end if;
  delete from vault.secrets where name = p_name;
end $$;

revoke execute on function public.turobook_secret_set(text, text), public.turobook_secret_get(text), public.turobook_secret_delete(text) from public, anon, authenticated;
grant execute on function public.turobook_secret_set(text, text), public.turobook_secret_get(text), public.turobook_secret_delete(text) to service_role;
grant select, insert, update, delete on public.turobook_stripe_state to service_role;
