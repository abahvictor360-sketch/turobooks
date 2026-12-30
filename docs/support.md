# Support messages and email alerts

Customers write from **Support** in the app; visitors write from the home page. Admins answer on their own **Support** page.
Each new message can also be emailed to `support@oasisorchardtechnologies.com`.

1. **Database:** run `supabase/migrations/20261230000000_turobook_support.sql`, then `20261231000000_turobook_support_alerts.sql`.
2. **Resend:** create an account at resend.com **with the support address itself**. Until a domain is verified, Resend only delivers to the account's own address. Create an API key with *Sending access*.
3. **Function:** Supabase → Edge Functions → Deploy a new function → Via editor. Name it exactly `turobook-support-notify` and paste `supabase/dashboard-paste/turobook-support-notify.ts`. Leave *Verify JWT* on. If the dashboard gives it another address, add it to `functionSlugs` in `app/config.js`.
4. **Secret:** Edge Functions → Secrets → `RESEND_API_KEY`. Never put the key in the code or in `app/config.js`.
5. **Test:** sign in as an admin → Support → **Send test email**. If it fails, the reason is shown there.

Optional secrets: `SUPPORT_EMAIL` (another recipient; needs a verified domain), `SUPPORT_FROM` (for example `FinAcctBook <support@your-domain>`, needs that domain verified in Resend), `SITE_URL` (the address used in links).

How it works: the browser saves the message, then calls the function with no content. The function finds messages not emailed yet, marks them, and sends one email each, so nobody can use it to send their own text or to email twice. If sending fails, the messages are tried again the next time anyone writes or an admin sends a test. Replies made by admins are not emailed.
