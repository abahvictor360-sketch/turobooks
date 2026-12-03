-- Turobook billing (Stripe). NOT YET APPLIED: review, then apply (see docs/billing.md).
-- Adds only turobook_ objects. Never touches the other app's tables or functions.

-- One row per account: which plan it pays for. Written ONLY by the Stripe webhook (service role); people can read their own row.
create table public.turobook_subscriptions (
  owner                  uuid primary key references auth.users(id) on delete cascade,
  plan                   text check (plan in ('accounting', 'payroll')),
  status                 text not null default 'none',
  billing_interval       text check (billing_interval in ('monthly', 'yearly')),
  stripe_customer_id     text unique,
  stripe_subscription_id text unique,
  trial_end              timestamptz,
  current_period_end     timestamptz,
  cancel_at_period_end   boolean not null default false,
  event_at               timestamptz not null default 'epoch',
  updated_at             timestamptz not null default now()
);
comment on table public.turobook_subscriptions is 'Turobook: the plan each account pays for, kept in step with Stripe by the turobook-stripe-webhook function.';
alter table public.turobook_subscriptions enable row level security;
create policy "turobook own subscription" on public.turobook_subscriptions for select to authenticated using ((select auth.uid()) = owner);
revoke all on public.turobook_subscriptions from anon, authenticated;
grant select on public.turobook_subscriptions to authenticated;   -- read only: no insert/update/delete policy exists

-- Access is granted while Stripe says the subscription is live (a trial, paid, or briefly past due while it retries the card).
create or replace function public.turobook_plan_of(uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select s.plan from public.turobook_subscriptions s
  where s.owner = uid and s.plan is not null and s.status in ('trialing', 'active', 'past_due');
$$;
revoke execute on function public.turobook_plan_of(uuid) from public, anon, authenticated;

-- Webhook helper: record the customer before any subscription exists (so Checkout can reuse it).
create or replace function public.turobook_set_customer(p_owner uuid, p_customer text) returns void
language sql security definer set search_path = '' as $$
  insert into public.turobook_subscriptions (owner, stripe_customer_id) values (p_owner, p_customer)
  on conflict (owner) do update set stripe_customer_id = coalesce(public.turobook_subscriptions.stripe_customer_id, excluded.stripe_customer_id);
$$;
revoke execute on function public.turobook_set_customer(uuid, text) from public, anon, authenticated;
grant execute on function public.turobook_set_customer(uuid, text) to service_role;

-- Webhook helper: apply a Stripe subscription event. Older events never overwrite newer ones. The owner comes from the
-- subscription metadata, or failing that from the customer already on file.
create or replace function public.turobook_apply_subscription(
  p_owner uuid, p_customer text, p_subscription text, p_plan text, p_status text, p_interval text,
  p_trial_end timestamptz, p_period_end timestamptz, p_cancel boolean, p_event_at timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare who uuid := p_owner; n int;
begin
  if who is null then select s.owner into who from public.turobook_subscriptions s where s.stripe_customer_id = p_customer; end if;
  if who is null or not exists (select 1 from auth.users u where u.id = who) then return false; end if;
  insert into public.turobook_subscriptions as s (owner, plan, status, billing_interval, stripe_customer_id, stripe_subscription_id, trial_end, current_period_end, cancel_at_period_end, event_at)
  values (who, p_plan, p_status, p_interval, p_customer, p_subscription, p_trial_end, p_period_end, coalesce(p_cancel, false), p_event_at)
  on conflict (owner) do update set plan = excluded.plan, status = excluded.status, billing_interval = excluded.billing_interval,
    stripe_customer_id = coalesce(excluded.stripe_customer_id, s.stripe_customer_id), stripe_subscription_id = excluded.stripe_subscription_id,
    trial_end = excluded.trial_end, current_period_end = excluded.current_period_end, cancel_at_period_end = excluded.cancel_at_period_end,
    event_at = excluded.event_at, updated_at = now()
  where s.event_at <= excluded.event_at;
  get diagnostics n = row_count;
  return n > 0;
end $$;
revoke execute on function public.turobook_apply_subscription(uuid, text, text, text, text, text, timestamptz, timestamptz, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.turobook_apply_subscription(uuid, text, text, text, text, text, timestamptz, timestamptz, boolean, timestamptz) to service_role;

-- Payroll data (employees and pay runs) can only be CHANGED by an account whose plan includes payroll (or a Turobook admin).
-- Unchanged payroll data is always allowed, so downgrading never blocks saving the rest of the books.
create or replace function public.turobook_guard_payroll() returns trigger
language plpgsql security definer set search_path = '' as $$
declare allowed boolean;
begin
  allowed := public.turobook_plan_of(new.owner) = 'payroll' or coalesce(public.turobook_is_admin(), false) or auth.uid() is distinct from new.owner;
  if allowed then return new; end if;
  if tg_op = 'INSERT' then
    if coalesce(jsonb_array_length(case when jsonb_typeof(new.data->'employees') = 'array' then new.data->'employees' end), 0) > 0
       or coalesce(jsonb_array_length(case when jsonb_typeof(new.data->'payRuns') = 'array' then new.data->'payRuns' end), 0) > 0 then
      raise exception 'Payroll is not included in your plan' using errcode = '42501';
    end if;
  elsif (new.data->'employees') is distinct from (old.data->'employees') or (new.data->'payRuns') is distinct from (old.data->'payRuns') then
    raise exception 'Payroll is not included in your plan' using errcode = '42501';
  end if;
  return new;
end $$;
revoke execute on function public.turobook_guard_payroll() from public, anon, authenticated;
create trigger turobook_guard_payroll before insert or update on public.turobook_workspaces for each row execute function public.turobook_guard_payroll();
