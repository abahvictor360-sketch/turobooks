-- REVIEW BEFORE RUNNING. Not applied to any project.
-- Creates the `turobook_leads` table (namespaced because the project is shared with another app) the landing page form posts to (script.js), with a safe policy set:
--   * anyone (anon key) may INSERT a lead, and nothing else: no read, update or delete from the browser;
--   * only Turobook admins may read or manage leads.
--
-- Assumption: your project already has the function turobook_is_admin() (the app calls it: app/supabase-repo.js).
-- If it is named or behaves differently, change the three admin policies below.

create table if not exists public.turobook_leads (
  id         uuid primary key default gen_random_uuid(),
  email      text not null check (char_length(email) between 5 and 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name       text check (char_length(name) <= 120),
  vehicles   text check (vehicles in ('1', '2–5', '6–15', '16+')),
  plan       text not null default 'host' check (plan in ('starter', 'host', 'fleet')),
  source     text not null default 'landing',
  status     text not null default 'New' check (status in ('New', 'Contacted', 'Converted', 'Dismissed')),
  created_at timestamptz not null default now()
);
-- A repeat sign-up fails with HTTP 409, which the landing page shows as "you are already on the list".
create unique index if not exists turobook_leads_email_key on public.turobook_leads (lower(email));

alter table public.turobook_leads enable row level security;

create policy "turobook leads: anyone can sign up" on public.turobook_leads for insert to anon, authenticated
  with check (status = 'New' and source = 'landing');
create policy "turobook leads: admins read" on public.turobook_leads for select to authenticated using (public.turobook_is_admin());
create policy "turobook leads: admins update" on public.turobook_leads for update to authenticated using (public.turobook_is_admin()) with check (public.turobook_is_admin());
create policy "turobook leads: admins delete" on public.turobook_leads for delete to authenticated using (public.turobook_is_admin());

-- The anon key must not be able to read leads back, and the form sends "Prefer: return=minimal" so it never needs to.
-- Before launch, put CAPTCHA or a rate limit in front of this insert: it is open to the internet by design.
