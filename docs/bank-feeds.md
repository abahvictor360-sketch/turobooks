# Bank feeds (planned, not built)

**Decision:** automatic bank transactions are postponed until Finakut has enough paying customers to justify the cost. Until then, people import the bank's CSV on **Bank Transactions**, which already supports choosing the bank account, editing descriptions, tax, posting and matching.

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

## Required: two-step login (MFA) before linking a bank

**Rule:** a customer must turn on MFA before they can link a bank account. Two-step login itself is built (see [`mfa.md`](mfa.md)) and optional. What remains for bank linking is points 1, the edge-function check in 3, 4 and the sync pause in 5.

1. **Connect bank** checks for MFA first. If it is off, the customer is taken through setup (scan a QR code with an authenticator app, type the 6-digit code) and then returned to linking.
2. Once MFA is on, every login asks for the code after the password.
3. **The server enforces it, not just the button.** The functions that create a link token and exchange the public token refuse a session that has not passed MFA (Supabase: the access token's `aal` claim must be `aal2`). Row Level Security must also require `aal2` for anyone with a verified factor, or the password alone would still open their books.
4. MFA cannot be turned off while a bank is linked: disconnect the bank first.
5. Lost phone: offer a second authenticator as a backup, and give admins a reset that is used only after checking who is asking. A reset also pauses bank syncing until MFA is set up again.
6. Customers who do not link a bank may use MFA but are not required to.

Supabase Auth has authenticator-app MFA built in. The PHP + MySQL version has none, so it would need its own before it could offer bank linking.

**Before starting:** confirm Canadian coverage and pricing, decide which plans include it, and add the network hosts Plaid needs to the environment allow-list.
