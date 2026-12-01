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
create unique index if not exists turobook_leads_email_key on public.turobook_leads (lower(email));

alter table public.turobook_leads enable row level security;

create policy "turobook leads: anyone can sign up" on public.turobook_leads for insert to anon, authenticated
  with check (status = 'New' and source = 'landing');
create policy "turobook leads: admins read" on public.turobook_leads for select to authenticated using ((select public.turobook_is_admin()));
create policy "turobook leads: admins update" on public.turobook_leads for update to authenticated using ((select public.turobook_is_admin())) with check ((select public.turobook_is_admin()));
create policy "turobook leads: admins delete" on public.turobook_leads for delete to authenticated using ((select public.turobook_is_admin()));

-- Defence in depth on top of RLS: the browser (anon) can only insert.
revoke all on public.turobook_leads from anon, authenticated;
grant insert on public.turobook_leads to anon;
grant select, insert, update, delete on public.turobook_leads to authenticated;
