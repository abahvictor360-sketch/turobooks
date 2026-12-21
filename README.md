# Turobook

Accounting for Turo hosts and small rental fleets. Upload receipts, review the extracted lines, post balanced
double-entry journals, reconcile the bank and run financial reports.

- **Landing page:** `index.html` (+ `styles.css`, `script.js`): product, accounting (with a worked journal and statements), modules, FAQ and a
  lead form (see *Leads and the admin console*). The accounting examples are tested against the real engine (`tests/landing.test.js`).
- **Pricing:** `pricing.html`. Plan cards and the comparison table render from `plans.js` (shared with signup and the admin console).
- **Accounts:** `signup.html`, `login.html`, `reset.html` (see *Sign-up and login*).
- **App:** `app/index.html` (static, no build step), shown at `/app`. Serve the repository root over HTTP to run it locally, for example
  `python3 -m http.server 8000` then open `http://localhost:8000/app/`. It no longer works when opened straight from disk (`file://`),
  because its files use absolute paths so that `/app` and `/app/` both work.
- **Admin console:** `admin/index.html`: leads, businesses, plans, MRR and an activity log for running Turobook itself.

## Addresses (Vercel)
`vercel.json` turns on clean URLs: `/pricing`, `/login`, `/signup`, `/reset` and `/app`. Links in the code still say `pricing.html`, `app/index.html` and so on
(so the site also works from any plain static server); Vercel redirects those to the clean address, keeping the query string and `#` part.
It also keeps `README.md`, `docs/`, `tests/`, `design-system/`, `admin/` and `.claude/` from being served, and adds basic security headers.

## What is in the app
Dashboard · Documents & imports · Transactions (Turo trips, expense receipts, bank) · Bills & Expenses (bills, expenses, suppliers) ·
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
`login.html`, `signup.html` and `reset.html` use `auth.js`, a thin layer over supabase-js (the same library and Supabase project as the app), so
one sign-in gives one shared session. The app sends signed-out visitors to `login.html`, and a brand-new account's workspace is created with the
business name typed on `signup.html`. **When `app/config.js` has no Supabase URL, everything runs in preview mode:** no account is created or
checked, no password is stored, and the pages say so. Dashboard settings to check (redirect URLs, confirmation emails, CAPTCHA): `docs/supabase.md`.

## Leads and the admin console
The landing page form POSTs to `turobook_leads` (public anon key, insert-only; only admins can read leads).
The database changes are in `supabase/migrations/`.

The in-app **Admin** page (below) is the real, connected admin. `admin/index.html` is a separate **local-preview console** for leads, plans and
revenue: it has no sign-in, only sees this browser's data, and says so on every page. Do not publish it without authentication.

## Tests
```
node tests/ledger.test.js && node tests/reports.test.js && node tests/payroll.test.js && node tests/admin.test.js && node tests/auth.test.js && node tests/landing.test.js && node tests/turo-receipt.test.js && php tests/php-api.test.php
```
`payroll.test.js` compares the port against the original MVP file when it is available.
UI behaviour was verified end to end in a headless browser and audited with axe-core (WCAG 2 A/AA): no violations.

## Two versions: Supabase or MySQL
| Version | Package | Host | Guide |
|---|---|---|---|
| **Supabase** | `downloads/turobook-supabase-node.zip` | Any Node.js host (Hostinger "Node.js app"); `npm start`, no env variables | `docs/node-supabase.md` |
| **MySQL** | `downloads/turobook-mysql-php.zip` + `downloads/turobook-mysql.sql` | PHP web hosting (Hostinger/cPanel `public_html`) | `docs/php-mysql.md` |

`app/config.js` picks the version: `apiUrl: '/api/'` uses the PHP + MySQL API in `api/`; empty `apiUrl` uses Supabase.
`bash scripts/build-packages.sh` rebuilds all three files. Tests: `php tests/php-api.test.php`, `node tests/server.test.js`.

## Supabase
The app is connected to the Supabase project **digibiz** (`mctrsqbupbptlrqjamid`), shared with another app; Turobook
only uses the table `public.turobook_workspaces`.

- **Sign-in:** email + password (Supabase Auth) through `login.html`. Signed-out visitors are redirected there before any data loads.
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

See `docs/supabase.md` for how the pieces fit together. `docs/drafts/` holds an unapplied sketch of a fully normalized schema, for
if per-table SQL reporting or shared accountant access is ever needed.

## Known limits
- **Two subscriptions:** *Accounting* (the books, no payroll) and *Accounting + Payroll* (adds the Payroll menu). Plans live in `plans.js`, which also feeds pricing, sign-up and the
  admin console. The app reads the plan from the signed-in account's subscription row (the sign-up choice only decides which plan is offered first).
  Accounts on Accounting see a locked *Payroll* item that explains the add-on. Old ids map across: `fleet` is Accounting + Payroll; `starter` and `host` are Accounting.
  Billing runs on Stripe (Checkout, 14-day trial, customer portal); the plan is kept in `turobook_subscriptions`, written only by a signed webhook, and the database refuses payroll changes without the payroll plan.
  Admins connect Stripe from **Admin → Stripe billing** (key stored in Supabase Vault, products/prices/webhook/portal created for them). Setup steps: [`docs/billing.md`](docs/billing.md). **Billing is built and tested but not switched on until the migration, functions and Stripe keys are set up.** Prices are placeholders.
- **Account codes are optional.** Chart of accounts has a *Use account codes* switch (saved per workspace in `data.settings`). On: a new account is offered the next free code for its type, which can be changed or cleared. Off: accounts show and are chosen by name only; codes already entered are kept and return when switched back on.
- **Turo receipt photos and screenshots are read too** (same on-device OCR). A receipt read from a photo is never posted in bulk: it is listed as needing a check until a person opens it.
- **Expense receipts are read too** (`app/expense-receipt.js`): a PDF's text, or a photo read by on-device OCR (tesseract.js from jsDelivr, loaded on first use; photos are not uploaded anywhere). Supplier, date, total, tax and a suggested account are filled in as one expense line, tax excluded (e.g. 15.33 + HST15 = 17.63). It is only ever a suggestion: the receipt stays Pending review, and a total that cannot be found falls back to typing it in. OCR can misread, so the status says to check every figure.
- **Bulk upload (Turo transactions only):** on Transactions → Turo you can choose many receipts, a whole folder, or drag them in (PDF, JPG, PNG, WebP; up to 200 files of 15 MB each).
  Receipts are read one at a time and added as *Pending review*. Select rows to post or reject them together. Nothing is posted unseen if its stated
  totals disagree, or it has no reservation number, date or figures; those are listed for review. Duplicate reservation numbers are skipped.
- Turo trip receipt PDFs are read in the browser (`app/turo-receipt.js`, pdf.js from jsDelivr): reservation, guest, vehicle, dates, trip price,
  discounts, extras, Turo fees, HST and earnings. Photos, scanned PDFs without a text layer and other suppliers' invoices are not read
  (no OCR or AI service is connected), so their figures are typed in.
- Payroll uses 2026 reference rates carried over from the original prototype. Verify against CRA T4127 / Revenu Québec before use.
