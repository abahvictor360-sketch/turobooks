// Opens the Stripe customer portal (update card, switch plan, cancel, invoices) for the signed-in account. Returns { url }.
import { stripeForm } from '../_shared/billing.js';
import { cors, json, stripe, currentUser, subscriptionRow, getState, siteUrl } from '../_shared/http.js';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const user = await currentUser(req); if (!user) return json({ error: 'Sign in with a confirmed email first.' }, 401);
    const row = await subscriptionRow(user.id);
    if (!row || !row.stripe_customer_id) return json({ error: 'no_customer' }, 404);
    const configuration = await getState('portal_configuration');    // set up from the Admin page; without it Stripe's default portal is used
    const s = await stripe('billing_portal/sessions', { method: 'POST', form: stripeForm({ customer: row.stripe_customer_id, configuration, return_url: `${siteUrl()}/app#/billing` }) });
    return json({ url: s.url });
  } catch (e) { console.error('portal', (e as Error).message); return json({ error: 'Could not open billing. Please try again.' }, 500); }
});
