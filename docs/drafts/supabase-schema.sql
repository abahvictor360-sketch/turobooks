-- DRAFT for review. Not applied to any project.
-- Model: each signed-in user owns one business ("workspace"); every row carries `owner` and Row Level Security
-- restricts access to that user. If you need several businesses per login, or accountant/employee access,
-- replace `owner` with a `business_id` plus a `business_members` table before applying.
--
-- The app talks to storage through one adapter (app/index.html: `repo`; see app/config.js). Today the adapter holds
-- one JSON document in localStorage. A Supabase adapter can map each collection below to its table.

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  business_name text not null,                       -- e.g. "Abbeygrate Car Rental"
  owner_name text, country text not null default 'Canada', currency char(3) not null default 'CAD',
  fiscal_start text not null default 'January', created_at timestamptz default now());

-- Reference data
create table accounts   (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  code text not null, name text not null, type text not null check (type in ('Asset','Liability','Equity','Income','Expense')), unique (owner, code), unique (owner, name));
create table tax_codes  (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  code text not null, name text not null, rate numeric(6,3) not null, treatment text not null, applies_to text[] not null,
  output_tax_account text, input_tax_account text, active boolean not null default true, unique (owner, code));
create table vehicles   (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  name text not null, make text, model text, year int, trim text, registration text, vin text, acquisition_date date, purchase_cost numeric(12,2), status text not null default 'Active', unique (owner, name));
create table customers  (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  name text not null, email text, phone text, address text, city text, status text not null default 'Active', unique (owner, name));
create table suppliers  (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  name text not null, category text, terms text, email text, phone text, address text, city text, status text not null default 'Active', unique (owner, name));

-- Documents and transactions
create table documents (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  name text not null, type text not null, status text not null, storage_path text,   -- file lives in Storage bucket "documents"
  created_at timestamptz default now());
create table transactions (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  document_id uuid references documents(id) on delete set null,
  transaction_type text not null check (transaction_type in ('turo','expense','sale')),
  tx_date date not null, reference text not null, description text, vehicle text, guest text, customer_name text, supplier text,
  status text not null default 'Pending review' check (status in ('Pending review','Posted','Rejected')),
  line_items jsonb not null default '[]',            -- [{name,kind,account,amount,taxCode,taxMode,rate}]
  revenue numeric(12,2) default 0, fees numeric(12,2) default 0, tax numeric(12,2) default 0, net numeric(12,2) default 0,
  paid boolean default false, pay_ref text, settled_by uuid, created_at timestamptz default now());
create table bank_transactions (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  tx_date date not null, description text, amount numeric(12,2) not null, matched boolean not null default false, matched_to uuid references transactions(id), source text,
  unique (owner, tx_date, description, amount));      -- mirrors the app's duplicate-import check

-- General ledger (double entry). A journal's lines must balance: enforce with a deferred constraint trigger.
create table journals (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  ref text not null, j_date date not null, description text, source text, manual boolean not null default false, unique (owner, ref));
create table journal_lines (id uuid primary key default gen_random_uuid(), journal_id uuid not null references journals(id) on delete cascade,
  account text not null, debit numeric(12,2) not null default 0 check (debit >= 0), credit numeric(12,2) not null default 0 check (credit >= 0),
  description text, check ((debit > 0) <> (credit > 0)));

-- Sales / purchases records (status is derived from the linked transaction in the app)
create table bills        (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  b_date date, reference text not null, party text, description text, amount numeric(12,2), due_date date, transaction_id uuid references transactions(id) on delete set null, unique (owner, reference));
create table invoices     (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  i_date date, reference text not null, party text, description text, account text, entered numeric(12,2), subtotal numeric(12,2), tax_amount numeric(12,2), amount numeric(12,2),
  tax_code text, tax_mode text, due_date date, order_id uuid, transaction_id uuid references transactions(id) on delete set null, unique (owner, reference));
create table sales_orders (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  o_date date, reference text not null, party text, description text, amount numeric(12,2), required_date date, status text not null default 'Open', unique (owner, reference));

-- Payroll
create table employees (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  first_name text not null, last_name text not null, email text, position text, employment_type text, rate numeric(10,2) not null, hours_per_week numeric(5,1) not null,
  frequency text not null, province text not null, federal_claim numeric(10,2), provincial_claim numeric(10,2), extra_tax numeric(10,2) default 0, hire_date date, vacation_pct numeric(4,1), status text not null default 'Active');
-- Do NOT add SIN or bank details without encryption (pgsodium / Vault) and a security review.
create table pay_runs (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  ref text not null, period_start date, period_end date, pay_date date not null, items jsonb not null, totals jsonb not null, tax_year int, unique (owner, ref));
create table reconciliations (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid() references profiles(id) on delete cascade,
  statement_date date not null, statement_balance numeric(12,2) not null, line_keys text[] not null, created_at timestamptz default now());

-- Row Level Security: a user sees and changes only their own rows.
do $$ declare t text; begin
  foreach t in array array['accounts','tax_codes','vehicles','customers','suppliers','documents','transactions','bank_transactions','journals','bills','invoices','sales_orders','employees','pay_runs','reconciliations'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "own rows" on %I for all using (owner = auth.uid()) with check (owner = auth.uid())', t);
  end loop;
end $$;
alter table profiles enable row level security;
create policy "own profile" on profiles for all using (id = auth.uid()) with check (id = auth.uid());
alter table journal_lines enable row level security;
create policy "own lines" on journal_lines for all using (exists (select 1 from journals j where j.id = journal_id and j.owner = auth.uid()))
  with check (exists (select 1 from journals j where j.id = journal_id and j.owner = auth.uid()));
