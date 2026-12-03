# How Turobook uses Supabase

This describes what the code in this repository actually does. The database itself lives in the Supabase project named in
`app/config.js`; the SQL that created the objects below is in [`../supabase/migrations/`](../supabase/migrations/).

## What is connected
| Piece | Where | Notes |
|---|---|---|
| Auth (email + password) | `login.html`, `signup.html`, `reset.html` → `auth.js` → supabase-js | One shared session in `localStorage`; the app reads the same one |
| Workspace storage | `app/supabase-repo.js` | One row per user in `turobook_workspaces` (`owner`, `data`, `profile`, `updated_at`), saved on every change with a retry banner |
| Admin accounts list and read-only "view books" | `app/admin.js` | Uses the functions `turobook_is_admin()` and `turobook_admin_users()`; the database refuses non-admins and never lets an admin write someone else's row |
| Landing page lead form | `script.js` | POSTs to `turobook_leads` with the public anon key (insert only; admins read) |

Only the public anon key is used in the browser. Never put the `service_role` key in any file here.

## Billing
Subscriptions (Accounting, Accounting + Payroll) are Stripe-backed: see [`billing.md`](billing.md). Uses `turobook_subscriptions`, three Edge Functions and a payroll write guard.

## Sign-in flow
1. A visitor opens `app/index.html`. With no session, `app/supabase-repo.js` sends them to `login.html?next=app/index.html`.
2. `login.html` / `signup.html` call Supabase Auth. Sign-up passes `business_name`, `owner_name` and the chosen `plan` as user metadata.
3. The app opens with the same session. For a brand-new account it creates the workspace row and seeds the profile from that metadata
   (it also offers to copy any data saved in this browser before the account existed).
4. `reset.html` handles the password-reset email link; the link signs the person in so they can choose a new password.

Settings to check in the Supabase dashboard (Authentication):
* **URL configuration:** Site URL = your domain. Add `https://YOUR-DOMAIN/app/index.html` (email confirmation) and `https://YOUR-DOMAIN/reset.html` (password reset) to **Redirect URLs**. These are the `.html` addresses the code sends; Vercel then shows the clean `/app` and `/reset`, keeping the sign-in token in the address.
* **Email provider:** keep "Confirm email" on; minimum password length 8 (the form requires letters and a number).
* **Attack protection:** enable CAPTCHA and keep default rate limits. Configure custom SMTP and brand the email templates before launch.

## What is still missing
* **Spam protection for the lead form.** `turobook_leads` accepts anonymous inserts by design; add CAPTCHA or a rate limit before a large launch.
* **Admin console (`admin/`)** is a separate local-preview page for leads, plans and revenue. It has no sign-in and does not read Supabase yet.
  The account list and read-only book viewer that *are* connected live inside the app (Admin menu, for admins only).
* **Subresource Integrity** for the supabase-js script tag (`app/index.html`, `login.html`, `signup.html`, `reset.html`): add an
  `integrity` hash for the pinned version once you can fetch it from the CDN, so a compromised CDN cannot serve different code.
