# Billing with Stripe

Two subscriptions, both billed monthly or yearly in CAD with a 14-day free trial (no card needed to start; the account adds one before the trial ends or the subscription is cancelled by Stripe):

| Plan id | Name | Includes |
|---|---|---|
| `accounting` | Accounting | the books, no payroll |
| `payroll` | Accounting + Payroll | the books plus the Payroll module |

Prices live in [`plans.js`](../plans.js) (placeholders: confirm before launch). `scripts/stripe-setup.mjs` creates matching prices in Stripe.

## How it works
```
browser (Billing page) ──► turobook-checkout ──► Stripe Checkout ──► card + trial
                                                         │
Stripe ──(signed event)──► turobook-stripe-webhook ──► turobook_subscriptions   ◄── the ONLY writer
browser ◄── reads its own row ◄───────────────────────────┘
browser (Manage billing) ──► turobook-portal ──► Stripe customer portal (switch plan, card, cancel, invoices)
```
* **What the account may use is decided by the database**, from `public.turobook_subscriptions`. People can read their own row and nothing else; there is no policy to write it. The plan is taken from the Stripe **price** (looked up by key `turobook_<plan>_<monthly|yearly>`), never from anything the browser sends.
* **Access is on** while the status is `trialing`, `active` or `past_due` (Stripe retries a failed card for a few days). It ends on `canceled`, `unpaid` or `incomplete_expired`.
* **Payroll is enforced in the database too.** A trigger on `turobook_workspaces` refuses to *change* `employees` or `payRuns` unless the account's plan is `payroll` (or it is a FinAcctBook admin). Unchanged payroll data is always allowed, so downgrading never blocks saving the rest of the books. The app also hides the Payroll menu and shows a locked page.
* **FinAcctBook admins** get everything on their own account (to test) and are never gated.
* The webhook ignores events for prices that are not FinAcctBook's, drops events older than the one already stored, and answers 500 on a database failure so Stripe retries.
* `requireSubscription` in `app/config.js` (default `false`): when `true`, an account without a live subscription sees only Billing and Settings. Left off, Accounting stays usable without a subscription; turn it on when you want a paywall.

## Easiest way: set Stripe up from the Admin page
1. Apply both migrations (`20261203000000_turobook_billing.sql` and `20261203010000_turobook_stripe_admin.sql`; and `20261223000000_turobook_plan_settings.sql` if you want admins to edit plans and prices) and deploy the four functions (`turobook-checkout`, `turobook-portal`, `turobook-admin-stripe`, and `turobook-stripe-webhook` with `--no-verify-jwt`).
2. Sign in as an admin → **Admin → Stripe billing**. Paste the Stripe secret key (start with `sk_test_…`). It is checked with Stripe and stored in Supabase Vault; it is never shown again (only the mode and last 4 characters).
3. Press **Set up products, prices, webhook and portal**. This creates the two products, the four prices (from `plans.js`), the customer portal, and the webhook endpoint, and saves the webhook signing secret in Vault. It is safe to press again after changing prices.
4. If the webhook already existed in Stripe, paste its signing secret (`whsec_…`) in the box that appears.

The functions read secrets from Vault first and fall back to the function secrets below, so the manual route still works. `turobook-admin-stripe` refuses anyone who is not a FinAcctBook admin (checked by the database, with the caller's own token).

## Manual setup (do in Stripe TEST mode first)
1. **Apply the migration** `supabase/migrations/20261203000000_turobook_billing.sql` (Supabase SQL editor, `supabase db push`, or the MCP `apply_migration`). It only adds `turobook_` objects.
2. **Create the products and prices** (reads the key from your terminal only, never stored):
   `STRIPE_SECRET_KEY=sk_test_... node scripts/stripe-setup.mjs`
3. **Deploy the three functions** in `supabase/functions/` (`supabase functions deploy turobook-checkout turobook-portal` and `supabase functions deploy turobook-stripe-webhook --no-verify-jwt`). The webhook must have JWT verification **off** because Stripe has no Supabase login; it is authenticated by its signature instead.
4. **Create the webhook endpoint.** Either re-run step 2 with `WEBHOOK_URL=https://<project-ref>.supabase.co/functions/v1/turobook-stripe-webhook` (prints the signing secret once), or add it in Stripe → Developers → Webhooks with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
5. **Set the function secrets** (Supabase → Edge Functions → Secrets, or `supabase secrets set`). Never put these in the repo or the browser:
   * `STRIPE_SECRET_KEY` = the `sk_test_…` key
   * `STRIPE_WEBHOOK_SECRET` = the `whsec_…` signing secret
   * `SITE_URL` = `https://turobook.vercel.app` (where Stripe sends people back to)

   `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are provided to functions automatically.
6. **Stripe dashboard → Settings → Billing → Customer portal:** turn it on; allow switching between the two plans, updating the card, cancelling and invoice history.
7. **Test**: sign up, open Billing, start a trial with card `4242 4242 4242 4242`, and check that the plan appears and Payroll opens (for the `payroll` plan). In Stripe's dashboard use *Test clocks* or the CLI to try renewal, failure and cancellation.
8. **Go live**: repeat steps 2–5 with the live key and live webhook, then redeploy. Consider enabling Stripe Tax (GST/HST) before charging real customers.

## Changing prices
Edit `plans.js`, then create new prices (a changed amount needs a new Stripe price): move the old price's lookup key aside in the Stripe dashboard and re-run `scripts/stripe-setup.mjs`. Existing subscribers stay on their old price until you move them.

## Tests
`node tests/billing.test.js` (signature check, price → plan mapping), `node tests/billing-functions.test.js` (the three functions with Stripe and the database faked, no network). The migration was also run against a scratch Postgres: webhook ordering, owner lookup by customer, a plan user editing employees, a free user blocked from adding employees, and no one able to write their own subscription.


## Hosting on Hostinger (turobook.oasisorchardtech.com)

The site is plain static files, so it also runs on Hostinger. Upload the whole repository to `public_html` (the `.htaccess` file is needed: it hides `docs`, `tests`, `supabase`, `scripts`, `.git` and adds clean URLs). Then, so sign-up emails and Stripe return to the right place:

1. Supabase, Authentication, URL Configuration: set **Site URL** to `https://turobook.oasisorchardtech.com` and add `https://turobook.oasisorchardtech.com/**` to **Redirect URLs**.
2. Supabase, Edge Functions, Secrets: set `SITE_URL` to `https://turobook.oasisorchardtech.com` (Stripe checkout and the billing portal return there; the default is the old Vercel address).
3. Stripe webhook URL does not change (it points at the Supabase function).

## Deploying without the command line

The dashboard editor cannot bundle `supabase/functions/_shared`, so `node supabase/build-dashboard-paste.mjs` writes one self-contained file per function to `supabase/dashboard-paste/`. In Supabase, Edge Functions, Deploy a new function, Via Editor: use the exact function name, paste the matching file, deploy. Then switch **Verify JWT** off for `turobook-stripe-webhook` only. Regenerate the files after changing anything under `supabase/functions`.

## If a function has a random address

The dashboard editor can deploy a function under a random address (for example `quick-response-ab12`) instead of its name. The function list shows the real address in the URL column. Either redeploy with the CLI (`supabase functions deploy <name>`, which uses the name), or map the names in `app/config.js` under `functionSlugs` and add a Supabase function secret `WEBHOOK_SLUG` holding the webhook function's address, then redeploy `turobook-admin-stripe`.

## Tax or VAT on the subscription

Admin → Plans and pricing → **Tax or VAT** switches one tax on or off: a name, a rate, and whether the prices already include it. It is stored with the other plan settings (no new migration) and shown on the pricing page, sign-up and the Billing page.

Saving also calls `set_tax` on `turobook-admin-stripe`, which creates a Stripe tax rate and remembers its id in `turobook_stripe_state`. `turobook-checkout` adds that rate to **new** subscriptions. Existing subscriptions keep the tax they started with; change those in Stripe. Both functions must be on the latest version.

It is a single flat rate for every customer. Different rates by province or country would need Stripe Tax instead.
