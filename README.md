# Turobook

Accounting for Turo hosts and small rental fleets. Upload receipts, review the extracted lines, post balanced
double-entry journals, reconcile the bank and run financial reports.

- **Landing page:** `index.html` (+ `styles.css`, `script.js`, shared `plans.js`). Pricing renders from `plans.js`; the sign-up form
  saves leads (see *Leads and the admin console*).
- **App:** `app/index.html` (static, no build step). Open the file, or serve the folder: `python3 -m http.server`.
- **Admin console:** `admin/index.html`: leads, businesses, plans, MRR and an activity log for running Turobook itself.

## What is in the app
Dashboard · Documents & imports · Transactions (Turo trips, expense receipts, bank) · Bills & Expenses (bills, suppliers) ·
Sales & Invoices (overview, sales transactions, invoices, sales orders) · Payroll (overview, employees, taxes) ·
Customers · Vehicles · Chart of accounts · Tax codes · General ledger · Financial reports · Bank reconciliation · Settings.

Nothing posts to the ledger until you review it. Posted entries can be edited (the journal is updated, never duplicated);
paid or bank-matched entries are locked until you undo the payment or match.

## Code layout (`app/`)
| File | Role |
|---|---|
| `ledger.js` | Accounting rules: line tax, balanced journals, bank match, payments, manual journals, account balances (pure) |
| `reports.js` | Balance sheet, P&L, vehicle P&L, AR/AP, cash flow, sales tax (pure) |
| `payroll.js` | Canadian payroll estimates and payroll journal (pure) |
| `app.js` | Shell, router, storage adapter (`repo`), Dashboard, Documents |
| `crud.js`, `lists.js` | Generic table + dialog pages; vehicles, customers, suppliers, accounts, tax codes |
| `transactions.js`, `bank.js`, `business.js` | Turo/expense/sale registers and review dialog; bank import & matching; bills, invoices, orders, payments |
| `gl.js`, `reports-page.js`, `recon.js`, `payroll-page.js`, `settings.js` | Remaining pages |
| `admin/metrics.js`, `admin/admin.js` | Admin metrics (pure, tested) and console UI |

Design tokens: `design-system/turobook/` (light liquid-glass, one blue accent, Inter, WCAG AA).

## Leads and the admin console
The landing page form POSTs to a `leads` table through Supabase's REST API using only the public anon key (insert-only), or, when
Supabase is not configured, keeps leads in this browser. **Until Supabase is configured, real visitors' sign-ups are not collected.**

The admin console reads through one adapter. Without `window.TUROBOOK_ADMIN_REPO` it is a **local preview with no sign-in** that only sees
this browser's data, and it says so on every page. Do not publish it without authentication. `docs/supabase-admin.sql` (draft, not
applied) adds the `leads` table, an `admin_users` allow-list, admin-only RLS and an `admin_businesses()` function so no service-role key
is ever needed in the browser.

## Tests
```
node tests/ledger.test.js && node tests/reports.test.js && node tests/payroll.test.js && node tests/admin.test.js
```
`payroll.test.js` compares the port against the original MVP file when it is available.
UI behaviour was verified end to end in a headless browser and audited with axe-core (WCAG 2 A/AA): no violations.

## Supabase
The app is connected to the Supabase project **digibiz** (`mctrsqbupbptlrqjamid`), shared with another app; Turobook
only uses the table `public.turobook_workspaces`.

- **Sign-in:** email + password (Supabase Auth). The app shows a sign-in screen before loading any data.
- **Storage:** one row per user (`owner` = `auth.uid()`), holding the books as JSON in `data` and business details in
  `profile`. Row Level Security limits each user to their own row; the `anon` role has no access to the table.
- **Wiring:** `app/config.js` holds the project URL and public anon key. `app/supabase-repo.js` signs the user in,
  fetches their row, provides `window.TUROBOOK_REPO` (same `load`/`save`/`profile`/`saveProfile` interface as the local
  adapter in `app/app.js`) and then loads the page scripts. Saves are sent in order; a failed save shows a banner
  with Retry and the browser warns before closing with unsaved changes.
- **First sign-in:** if the browser holds data from the local-only version, the app offers to copy it into the account.
- **Offline / no account:** empty `supabaseUrl` in `config.js` and the app falls back to localStorage as before.
- If two tabs edit the same books at once, the last save wins.

### Admin
Admins are listed by email in `public.turobook_admins` (not readable through the API). Currently: `abahvictor760@gmail.com`.
An admin gets an **Admin** page listing every Turobook account (email, business, sign-up, last sign-in, last saved,
record counts) and can open any account's books **read-only** (`?viewAs=<user id>`; a banner shows and nothing is saved).
The database enforces this: `turobook_is_admin()` requires the email to be confirmed, `turobook_admin_users()` refuses
non-admins, and admins have a SELECT-only policy on other users' rows.
To add an admin: `insert into public.turobook_admins (email) values ('person@example.com');` (lowercase) in the SQL editor.

`docs/supabase-schema.sql` is a draft of a fully normalized schema (not applied) for when per-table SQL reporting or
shared accountant access is needed.

## Known limits
- Receipt PDFs and images are not read automatically: no OCR or AI service is connected, so figures are typed in.
- Payroll uses 2026 reference rates carried over from the original prototype. Verify against CRA T4127 / Revenu Québec before use.
