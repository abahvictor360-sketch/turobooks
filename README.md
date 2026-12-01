# Turobook

Accounting for Turo hosts and small rental fleets. Upload receipts, review the extracted lines, post balanced
double-entry journals, reconcile the bank and run financial reports.

- **Landing page:** `index.html` (+ `styles.css`, `script.js`): product, accounting (with a worked journal and statements), modules, FAQ and a
  lead form (see *Leads and the admin console*). The accounting examples are tested against the real engine (`tests/landing.test.js`).
- **Pricing:** `pricing.html`. Plan cards and the comparison table render from `plans.js` (shared with signup and the admin console).
- **Accounts:** `signup.html`, `login.html`, `reset.html` (see *Sign-up and login*).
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
| `auth.js`, `auth-pages.js`, `auth.css` | Supabase Auth client (tested with a fake network) and the login, signup and reset pages |
| `plans.js` | Plan catalogue and feature matrix (pricing page, signup, admin) |

Design tokens: `design-system/turobook/` (light liquid-glass, one blue accent, Inter, WCAG AA).

## Sign-up and login
`auth.js` talks to Supabase Auth over REST with the public anon key (sign up, password login, email confirmation, password reset, refresh,
sign out). Sessions are kept in `localStorage`. When Supabase is configured (`app/config.js`), the app requires a session and shows a
Sign out button. **When it is not configured, everything runs in preview mode:** no account is created or checked, no password is stored,
and the pages say so. Password reset needs your domain in Supabase's redirect URLs (`docs/supabase-auth.sql` lists the dashboard settings and
adds a trigger that creates the workspace profile from the sign-up form). The admin console has no sign-in yet (see below).

## Leads and the admin console
The landing page form POSTs to a `leads` table through Supabase's REST API using only the public anon key (insert-only), or, when
Supabase is not configured, keeps leads in this browser. **Until Supabase is configured, real visitors' sign-ups are not collected.**

The admin console reads through one adapter. Without `window.TUROBOOK_ADMIN_REPO` it is a **local preview with no sign-in** that only sees
this browser's data, and it says so on every page. Do not publish it without authentication. `docs/supabase-admin.sql` (draft, not
applied) adds the `leads` table, an `admin_users` allow-list, admin-only RLS and an `admin_businesses()` function so no service-role key
is ever needed in the browser.

## Tests
```
node tests/ledger.test.js && node tests/reports.test.js && node tests/payroll.test.js && node tests/admin.test.js && node tests/auth.test.js && node tests/landing.test.js
```
`payroll.test.js` compares the port against the original MVP file when it is available.
UI behaviour was verified end to end in a headless browser and audited with axe-core (WCAG 2 A/AA): no violations.

## Connecting Supabase
All persistence goes through `repo` in `app/app.js` (`load()`, `save(data)`, `profile()`, `saveProfile(p)`).
Put your project URL and public anon key in `app/config.js` and supply a Supabase-backed `window.TUROBOOK_REPO`.
`docs/supabase-schema.sql` is a draft schema with per-user Row Level Security (not applied anywhere).

## Known limits
- Receipt PDFs and images are not read automatically: no OCR or AI service is connected, so figures are typed in.
- Payroll uses 2026 reference rates carried over from the original prototype. Verify against CRA T4127 / Revenu Québec before use.
- Data lives in the browser until the account is connected.
