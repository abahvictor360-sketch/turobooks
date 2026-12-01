# Turobook

Accounting for Turo hosts and small rental fleets. Upload receipts, review the extracted lines, post balanced
double-entry journals, reconcile the bank and run financial reports.

- **Landing page:** `index.html` (+ `styles.css`, `script.js`)
- **App:** `app/index.html` (static, no build step). Open the file, or serve the folder: `python3 -m http.server`.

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

Design tokens: `design-system/turobook/` (light liquid-glass, one blue accent, Inter, WCAG AA).

## Tests
```
node tests/ledger.test.js && node tests/reports.test.js && node tests/payroll.test.js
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
