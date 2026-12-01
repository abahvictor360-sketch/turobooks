# Draft SQL (not applied, not what is connected)

These three files sketch a **normalized** database (separate tables for transactions, journals, vehicles and so on, with
per-table Row Level Security). They were written before the app was connected to Supabase.

The connected project uses a simpler design: **one row per user** in `turobook_workspaces` holding the whole workspace as JSON
(see [`../supabase.md`](../supabase.md)). Keep these drafts only as a reference for a future move to a relational model,
for example if you want server-side reporting or sharing a business between several logins. Do not run them against the live project.
