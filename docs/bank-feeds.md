# Bank feeds (planned, not built)

**Decision:** automatic bank transactions are postponed until FinAcctBook has enough paying customers to justify the cost. Until then, people import the bank's CSV on **Bank Transactions**, which already supports choosing the bank account, editing descriptions, tax, posting and matching.

**Goal:** a customer connects their bank or credit card once, and new transactions appear on Bank Transactions without downloading a statement. Everything after that (account choice, tax, Post, Match, reconciliation) stays as it is.

**Likely provider:** Plaid (Link for the sign-in window, Transactions for the data). Not yet verified from Plaid's own docs:

* whether the customer's Canadian banks and cards are covered, and under which country code;
* per-connection pricing, and Plaid's approval process for production access;
* privacy policy and consent wording Plaid requires.

**Rough design, so the existing app does not have to change much:**

1. A **Connect bank** button that opens Plaid Link.
2. Three Supabase Edge Functions (like the Stripe ones): create a link token, exchange the public token, and sync transactions. The Plaid secret and each connection's access token stay on the server only (Vault or a service-role-only table), never in browser code.
3. A service-role-only table for connections, prefixed `turobook_`.
4. Synced transactions are added as ordinary rows in the bank list for the chosen bank account, using the existing duplicate check (date, description, amount, account), so nothing posts twice.
5. Build and test in Plaid's free sandbox first; go live only after Plaid approves the account.

**Before starting:** confirm Canadian coverage and pricing, decide which plans include it, and add the network hosts Plaid needs to the environment allow-list.
