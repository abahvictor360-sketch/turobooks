-- Turobook support email alerts: remembers which messages the team has already been emailed about.
-- Run after 20261230000000_turobook_support.sql. Messages already there are not emailed. Safe to run again.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'turobook_support_messages' and column_name = 'notified_at') then
    alter table public.turobook_support_messages add column notified_at timestamptz;
    update public.turobook_support_messages set notified_at = now();
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'turobook_support_requests' and column_name = 'notified_at') then
    alter table public.turobook_support_requests add column notified_at timestamptz;
    update public.turobook_support_requests set notified_at = now();
  end if;
end $$;
create index if not exists turobook_support_messages_unsent on public.turobook_support_messages (id) where notified_at is null and not from_admin;
create index if not exists turobook_support_requests_unsent on public.turobook_support_requests (id) where notified_at is null;
-- Only the alert function (service role) may set it; customers and visitors have no grant on this column.
grant select, update on public.turobook_support_messages, public.turobook_support_requests to service_role;
