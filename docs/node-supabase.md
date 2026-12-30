# Running FinAcctBook on a Node.js host with Supabase

This is the **Supabase version**. Accounts and books live in the Supabase project set in `app/config.js` (project **digibiz**).
For the MySQL version on PHP hosting, see [`php-mysql.md`](php-mysql.md).

`server.js` is a small web server with no dependencies: it serves the site, turns `/login` into `login.html`, adds security
headers and hides project files. The Supabase address and public key are already in `app/config.js`, so environment variables
are **optional**. To set them, import [`downloads/turobook.env`](../downloads/turobook.env) (a copy of `.env.example`) on
Hostinger's Node.js screen and edit the values:

| Variable | What to put |
|---|---|
| `SUPABASE_URL` | Supabase → Project Settings → API → Project URL, e.g. `https://abcd.supabase.co` |
| `SUPABASE_ANON_KEY` | The **anon / publishable** key. Never the service_role / secret key: the server refuses to start with it. |
| `REQUIRE_SUBSCRIPTION` | `true` to require a live subscription; `false` until Stripe billing is set up |
| `PORT` | Leave it out: Hostinger sets it |

The values are sent to the browser (they are public by design; Row Level Security protects each account's data).
A `.env` file next to `server.js` works too; it is never served to visitors.

## Hostinger "Node.js app"

**From GitHub:** choose the `turobooks` repository and the branch that contains `package.json` and `server.js`
(`ccr-d7918ccf-1ys957` until PR #3 is merged, then the main branch). **Or upload** `downloads/turobook-supabase-node.zip`.

Settings if Hostinger asks:

| Setting | Value |
|---|---|
| Framework | Other / Express (none needed) |
| Node version | 18 or newer |
| Install command | `npm install` (installs nothing) |
| Build command | `npm run build` (nothing to build) |
| Start command | `npm start` |
| Entry file | `server.js` |
| Environment variables | optional: import `turobook.env` (see above) |

## After it is live

In Supabase (account kngviktor9@gmail.com → project **digibiz** → Authentication → **URL Configuration**):
- set **Site URL** to your new address, and
- add `https://YOUR-DOMAIN/**` to **Redirect URLs**,

so confirmation and password-reset emails link back to your site.

Check it: open `https://YOUR-DOMAIN/login`, sign up, confirm the email, and the app opens.
