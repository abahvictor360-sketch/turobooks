-- DRAFT for review. Not applied to any project.
-- Model: each signed-in user owns one or more businesses (workspaces); every
-- row is scoped to a business, and Row Level Security limits access to members.

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  business_name text not null,          -- e.g. "Abbeygrate Car Rental"
  owner_name text,
  currency char(3) not null default 'CAD',
  country text not null default 'Canada',
  created_at timestamptz default now()
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references profiles(id) on delete cascade,
  name text not null, type text not null, status text not null,
  storage_path text,                    -- file in Supabase Storage bucket "documents"
  created_at timestamptz default now()
);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references profiles(id) on delete cascade,
  document_id uuid references documents(id) on delete set null,
  tx_date date not null, reference text, description text, type text,
  revenue numeric(12,2) not null default 0, fees numeric(12,2) not null default 0,
  status text not null default 'Pending review',   -- Pending review | Posted | Rejected
  created_at timestamptz default now()
);

create table bank_transactions (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references profiles(id) on delete cascade,
  tx_date date not null, description text, amount numeric(12,2) not null,
  matched boolean not null default false, source text
);

-- Row Level Security: a user sees and changes only their own rows.
alter table profiles          enable row level security;
alter table documents         enable row level security;
alter table transactions      enable row level security;
alter table bank_transactions enable row level security;

create policy "own profile"   on profiles          for all using (id = auth.uid())    with check (id = auth.uid());
create policy "own documents" on documents         for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy "own tx"        on transactions      for all using (owner = auth.uid()) with check (owner = auth.uid());
create policy "own bank"      on bank_transactions for all using (owner = auth.uid()) with check (owner = auth.uid());
-- Later tables (journal lines, accounts, vehicles, invoices, ...) follow the same owner + RLS pattern.
