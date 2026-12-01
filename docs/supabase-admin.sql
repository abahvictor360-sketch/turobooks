-- DRAFT for review. Not applied to any project. Apply after docs/supabase-schema.sql.
-- Adds: public lead capture for the landing page, and an admin allow-list with admin-only access.
--
-- Security model
--   * The landing page may only INSERT a lead, using the public anon key. It cannot read, update or delete anything.
--   * Admins are listed in admin_users (managed here in SQL, never from the browser). Everything admin-only is guarded
--     by is_admin() through Row Level Security, so the browser never needs the service-role key.
--   * Never put the service-role key in app/, admin/ or the landing page.
--   * The anon insert is spam-prone: put Cloudflare Turnstile / hCaptcha or a rate limit (Edge Function) in front before launch.

create table leads (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 5 and 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name text check (char_length(name) <= 120),
  vehicles text check (vehicles in ('1', '2–5', '6–15', '16+')),
  plan text not null default 'host' check (plan in ('starter', 'host', 'fleet')),
  source text not null default 'landing',
  status text not null default 'New' check (status in ('New', 'Contacted', 'Converted', 'Dismissed')),
  created_at timestamptz not null default now()
);
create unique index leads_email_key on leads (lower(email));   -- a repeat sign-up returns HTTP 409, which the landing page treats as "already on the list"

create table admin_users (user_id uuid primary key references auth.users on delete cascade, created_at timestamptz default now());
-- Add an admin (run as project owner):  insert into admin_users (user_id) select id from auth.users where email = 'you@example.com';

create or replace function is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from admin_users where user_id = auth.uid()) $$;
revoke all on function is_admin() from public; grant execute on function is_admin() to authenticated;

-- Per-business admin metadata (plan, status, notes) kept apart from the customer's own data
create table business_admin (
  profile_id uuid primary key references profiles(id) on delete cascade,
  plan text not null default 'starter' check (plan in ('starter', 'host', 'fleet')),
  status text not null default 'Trial' check (status in ('Trial', 'Active', 'Past due', 'Suspended', 'Cancelled')),
  notes text check (char_length(notes) <= 300), updated_at timestamptz default now()
);
create table admin_log (id uuid primary key default gen_random_uuid(), at timestamptz not null default now(),
  admin_id uuid not null default auth.uid() references auth.users, action text not null, detail text);

alter table leads enable row level security;
alter table admin_users enable row level security;
alter table business_admin enable row level security;
alter table admin_log enable row level security;

create policy "anyone can sign up"  on leads for insert to anon, authenticated with check (status = 'New' and source = 'landing');
create policy "admins read leads"   on leads for select to authenticated using (is_admin());
create policy "admins update leads" on leads for update to authenticated using (is_admin()) with check (is_admin());
create policy "admins delete leads" on leads for delete to authenticated using (is_admin());
create policy "see own admin row"   on admin_users for select to authenticated using (user_id = auth.uid());
create policy "admins manage business_admin" on business_admin for all to authenticated using (is_admin()) with check (is_admin());
create policy "admins read log"     on admin_log for select to authenticated using (is_admin());
create policy "admins write log"    on admin_log for insert to authenticated with check (is_admin() and admin_id = auth.uid());

-- One call for the Businesses page: profile + admin metadata + record counts. Customers' ledger rows stay private;
-- admins only receive counts and the last activity date.
create or replace function admin_businesses()
returns table (id uuid, name text, contact text, country text, plan text, status text, notes text, records bigint, last_activity date)
language sql stable security definer set search_path = public as $$
  select p.id, p.business_name, p.owner_name, p.country, coalesce(a.plan, 'starter'), coalesce(a.status, 'Trial'), a.notes,
         (select count(*) from transactions t where t.owner = p.id),
         (select max(t.tx_date) from transactions t where t.owner = p.id)
  from profiles p left join business_admin a on a.profile_id = p.id
  where is_admin();
$$;
revoke all on function admin_businesses() from public; grant execute on function admin_businesses() to authenticated;
