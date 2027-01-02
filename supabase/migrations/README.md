# Applied migrations

These are the exact statements applied to the Supabase project in `app/config.js` (project **digibiz**, shared with another
app), copied from its migration history. File names match the recorded versions, so the Supabase CLI sees them as applied.

| Version | What it does |
|---|---|
| `20261201183341_turobook_workspaces` | One row per user holding their books as JSON; RLS: own row only |
| `20261201183921_turobook_admin` | Admin list by email (confirmed email required), admin read-only policy, `turobook_admin_users()` |
| `20261201192310_turobook_leads` | Landing-page leads: anonymous insert only; admins read/manage |
| `20261203000000_turobook_billing` | **Not applied yet.** Stripe subscriptions table (read-only to users, written by the webhook), webhook helper functions, payroll write guard. See [`docs/billing.md`](../../docs/billing.md) |
| `20261230000000_turobook_support` | **Not applied yet.** Support conversations between customers and admins, and messages from the home-page form |
| `20261231000000_turobook_support_alerts` | **Not applied yet.** Marks which support messages have been emailed to the team. See [`docs/support.md`](../../docs/support.md) |
| `20270102000000_turobook_mfa` | **Not applied yet.** Two-step login: an account that has it on cannot be opened with the password alone. See [`docs/mfa.md`](../../docs/mfa.md) |

The project also has two migrations from the other app (`init_digibiz`, `wallet_and_billing`); they are not Finakut's and are not kept here.

**Adding a change:** write a new file `YYYYMMDDHHMMSS_name.sql`, review it, then apply it (Supabase dashboard SQL editor,
`supabase db push`, or the MCP `apply_migration` tool) and keep the file name in step with the recorded version.
Prefix every object with `turobook_` and never modify the other app's objects (`profiles`, `handle_new_user`, `on_auth_user_created`, …).
