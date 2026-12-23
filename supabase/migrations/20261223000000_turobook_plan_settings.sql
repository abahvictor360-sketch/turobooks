-- Turobook plan names, prices and feature lists, editable by an admin from the Admin page.
-- Anyone may READ (the public pricing page needs it); only a Turobook admin may change it. Adds only turobook_ objects.
create table public.turobook_plan_settings (
  id         int primary key check (id = 1),
  data       jsonb not null,
  updated_at timestamptz not null default now()
);
comment on table public.turobook_plan_settings is 'Turobook: admin-edited plan catalogue (names, monthly CAD prices, blurbs, features, yearly discount). One row, id = 1.';
alter table public.turobook_plan_settings enable row level security;
create policy "turobook plans readable" on public.turobook_plan_settings for select to anon, authenticated using (true);
create policy "turobook plans admin insert" on public.turobook_plan_settings for insert to authenticated with check ((select public.turobook_is_admin()));
create policy "turobook plans admin update" on public.turobook_plan_settings for update to authenticated using ((select public.turobook_is_admin())) with check ((select public.turobook_is_admin()));
create policy "turobook plans admin delete" on public.turobook_plan_settings for delete to authenticated using ((select public.turobook_is_admin()));
revoke all on public.turobook_plan_settings from anon, authenticated;
grant select on public.turobook_plan_settings to anon, authenticated;
grant insert, update, delete on public.turobook_plan_settings to authenticated;   -- the policies above limit these to admins
