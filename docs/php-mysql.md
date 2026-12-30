# Running FinAcctBook on PHP + MySQL (Hostinger, cPanel)

This is the **MySQL version**. For the Supabase version on a Node.js host, see [`node-supabase.md`](node-supabase.md).

FinAcctBook can run on ordinary PHP hosting with a MySQL database instead of Vercel + Supabase. The browser app is unchanged;
a small PHP API in `api/` does what Supabase did: accounts and sign-in, saving each account's books, the Admin page,
landing-page leads and Stripe billing. The browser never connects to MySQL directly.

**Needs:** PHP 8.0 or newer with the `pdo_mysql`, `mbstring`, `sodium` and `curl` extensions (all on by default at Hostinger),
and MySQL 5.7+ or MariaDB 10.3+.

## Files

| File | What it is |
|---|---|
| `database/turobook-mysql.sql` | The database. Import it once. It only creates tables, so importing it again is harmless. |
| `api/` | The PHP API. `api/index.php` is the only file reachable from the web. |
| `api/config.sample.php` | Settings template. Copy it to `api/config.php` and fill it in. |
| `.htaccess` | Clean links (`/login`), security headers, and blocks project folders such as `database/` and `docs/`. |
| `scripts/build-packages.sh` | Builds `turobook-mysql-php.zip` (website + API with `apiUrl` already set), `turobook-mysql.sql`, and the Supabase/Node version `turobook-supabase-node.zip`, into `dist/` and `downloads/`. |

## Set up on Hostinger

1. **Create the database.** hPanel → Websites → your site → **Databases → MySQL Databases**. Create a database and a user;
   note the database name, user name and password (Hostinger prefixes them, e.g. `u123456789_turobook`).
2. **Import the tables.** Next to the new database, open **phpMyAdmin** → select the database → **Import** →
   choose `turobook-mysql.sql` → **Go**. You should see nine `turobook_` tables.
3. **Upload the site.** hPanel → **File Manager** → `public_html` → upload `turobook-mysql-php.zip` → right-click → **Extract**.
   (Delete Hostinger's placeholder `default.php`/`index.php` from `public_html` first if there is one.)
4. **Fill in the settings.** In File Manager, open `public_html/api`, copy `config.sample.php` to `config.php`, and edit it:
   - `db`: host `localhost`, and the database name, user and password from step 1.
   - `site_url`: your address, e.g. `https://turobook.ca` (no slash at the end).
   - `mail_from`: an email address on your domain, e.g. `no-reply@turobook.ca`. Create that mailbox in hPanel → Emails,
     or confirmation and reset emails may land in spam or not arrive.
   - `app_key`: 64 random hexadecimal characters. In hPanel → Advanced → **SSH** run
     `php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"`, or use any password generator set to hex (0-9, a-f), 64 characters.
5. **Turn on HTTPS.** hPanel → Security → **SSL** (free certificate) and switch on **Force HTTPS**.
6. **Check it.** Open `https://yourdomain/api/?r=health`. It should say `"ok":true` and `"database":"connected"`.
   If it lists `missing_tables`, repeat step 2; if it says the database is not reachable, check step 4.
7. **Create your admin account.** Open `https://yourdomain/signup`, sign up with **abahvictor760@gmail.com**, and click the
   link in the confirmation email. The **Admin** page appears in the sidebar. To add another admin, run in phpMyAdmin:
   `INSERT INTO turobook_admins (email) VALUES ('person@example.com');` (lowercase).

## Stripe billing (optional)

Sign in as an admin → **Admin** → **Stripe billing** → paste your secret key → **Check and save key** → **Set up products,
prices, webhook and portal**. Keys are encrypted with `app_key` before they are stored. The webhook address is
`https://yourdomain/api/?r=billing/webhook`. Once subscriptions work, set `enforce_plans` to `true` in `config.php` so payroll
is only editable on the Accounting + Payroll plan.

## Moving data from Supabase

Each person can download a backup (**Settings → Download backup**) on the old site and **Restore from backup** after signing
up on the new one. Accounts and passwords cannot be copied from Supabase, so everyone signs up again.

## Security notes

- Passwords are hashed with PHP `password_hash()`. Sessions are random tokens in an HttpOnly, SameSite=Lax cookie; only
  their SHA-256 hash is stored. Emailed links are single-use and expire (confirm: 3 days, reset: 1 hour).
- Every request that changes data must send the header `X-Turobook: 1`; another site cannot add it, which blocks
  cross-site request forgery. All SQL uses prepared statements.
- Sign-in, sign-up, password reset and the lead form are rate-limited per IP address (and per email for sign-in).
- `api/config.php` holds the database password. `.htaccess` blocks it from the web; never commit it (it is in `.gitignore`).
- Admins can read any account's books but never change them.

## Limits

- Workspace size: each save sends the whole set of books, so very large books need `post_max_size` above the default
  (Hostinger allows raising it in hPanel → Advanced → PHP Configuration).
- Two tabs editing the same books at once: the last save wins, as with Supabase.
- Email uses PHP `mail()`. If messages do not arrive, check the `mail_from` mailbox exists, then look at hPanel → Emails → logs.
