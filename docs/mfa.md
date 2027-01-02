# Two-step login (MFA)

Optional for each account: **Settings → Two-step login (MFA)**. After the password, the person types a 6-digit code from an authenticator app. Supabase version only; the PHP + MySQL version does not offer it.

## Turn it on for the website
1. Run `supabase/migrations/20270102000000_turobook_mfa.sql` in the Supabase SQL Editor. Until then customers do not see the setting and admins see a reminder there.
2. Supabase → Authentication → Multi-Factor: *TOTP (App Authenticator)* must be enabled.
3. Redeploy `turobook-checkout` and `turobook-portal` from `supabase/dashboard-paste/`, so billing also refuses a login that skipped the code.

## How it works
* `app/mfa.js` does the work for the login pages (`auth.js`) and the app. `app/security.js` is the Settings panel.
* **The database enforces it.** `turobook_mfa_ok()` is true when the login passed the code step or the account has no verified authenticator. Restrictive policies apply it to workspaces, subscriptions and support messages, and `turobook_is_admin()` includes it, so every admin power needs the code too.
* A password reset link asks for the code before a new password can be chosen.
* Removing an authenticator needs a current code.

## Lost phone
* A backup authenticator (Settings → Add a backup authenticator) avoids the problem: any of them can be used to log in.
* Otherwise an admin opens **Admin → Accounts → Reset**, after checking who is asking. The account is logged out everywhere and the password alone opens it again. The admin must have two-step login on for their own account.
* An admin who loses their only phone: Supabase dashboard → SQL Editor → `delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'the admin email');`
