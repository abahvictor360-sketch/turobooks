create table public.turobook_workspaces (
  owner uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb,
  profile jsonb,
  updated_at timestamptz not null default now()
);
comment on table public.turobook_workspaces is 'Turobook: one JSON document of books per signed-in user.';

alter table public.turobook_workspaces enable row level security;

create policy "turobook own select" on public.turobook_workspaces for select to authenticated using ((select auth.uid()) = owner);
create policy "turobook own insert" on public.turobook_workspaces for insert to authenticated with check ((select auth.uid()) = owner);
create policy "turobook own update" on public.turobook_workspaces for update to authenticated using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
create policy "turobook own delete" on public.turobook_workspaces for delete to authenticated using ((select auth.uid()) = owner);

create or replace function public.turobook_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger turobook_touch before update on public.turobook_workspaces for each row execute function public.turobook_touch();

revoke all on public.turobook_workspaces from anon;
grant select, insert, update, delete on public.turobook_workspaces to authenticated;
