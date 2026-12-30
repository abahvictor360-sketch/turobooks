-- Turobook support: one conversation per customer. Customers write and read their own; admins read all and reply.
-- Messages cannot be changed or deleted through the API. Adds only turobook_ objects.
create table public.turobook_support_messages (
  id         bigint generated always as identity primary key,
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  from_admin boolean not null default false,
  body       text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index turobook_support_owner on public.turobook_support_messages (owner, id);
alter table public.turobook_support_messages enable row level security;
create policy "turobook support read" on public.turobook_support_messages for select to authenticated
  using (owner = (select auth.uid()) or (select public.turobook_is_admin()));
create policy "turobook support write" on public.turobook_support_messages for insert to authenticated
  with check ((owner = (select auth.uid()) and not from_admin) or (from_admin and (select public.turobook_is_admin())));
revoke all on public.turobook_support_messages from anon, authenticated;
grant select on public.turobook_support_messages to authenticated;
grant insert (owner, from_admin, body) on public.turobook_support_messages to authenticated;

-- At most 20 messages an hour from one customer.
create function public.turobook_support_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.from_admin and (select count(*) from public.turobook_support_messages m
      where m.owner = new.owner and not m.from_admin and m.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'You have sent a lot of messages. Please wait a little before sending more.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.turobook_support_limit() from public, anon, authenticated;
create trigger turobook_support_limit before insert on public.turobook_support_messages for each row execute function public.turobook_support_limit();

-- Home-page contact form: anyone may send, only admins may read, mark done or delete.
create table public.turobook_support_requests (
  id         bigint generated always as identity primary key,
  email      text not null check (char_length(email) between 5 and 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name       text check (char_length(name) <= 120),
  body       text not null check (length(btrim(body)) between 1 and 4000),
  done       boolean not null default false,
  created_at timestamptz not null default now()
);
create index turobook_support_requests_time on public.turobook_support_requests (created_at);
alter table public.turobook_support_requests enable row level security;
create policy "turobook requests: anyone sends" on public.turobook_support_requests for insert to anon, authenticated with check (true);
create policy "turobook requests: admins read" on public.turobook_support_requests for select to authenticated using ((select public.turobook_is_admin()));
create policy "turobook requests: admins update" on public.turobook_support_requests for update to authenticated
  using ((select public.turobook_is_admin())) with check ((select public.turobook_is_admin()));
create policy "turobook requests: admins delete" on public.turobook_support_requests for delete to authenticated using ((select public.turobook_is_admin()));
revoke all on public.turobook_support_requests from anon, authenticated;
grant insert (email, name, body) on public.turobook_support_requests to anon, authenticated;
grant select, delete on public.turobook_support_requests to authenticated;   -- the policies above limit these to admins
grant update (done) on public.turobook_support_requests to authenticated;

-- At most 5 an hour from one email address and 100 an hour in total.
create function public.turobook_support_request_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.turobook_support_requests r where lower(r.email) = lower(new.email) and r.created_at > now() - interval '1 hour') >= 5
     or (select count(*) from public.turobook_support_requests r where r.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'Too many messages right now. Please try again in an hour.' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke execute on function public.turobook_support_request_limit() from public, anon, authenticated;
create trigger turobook_support_request_limit before insert on public.turobook_support_requests for each row execute function public.turobook_support_request_limit();
