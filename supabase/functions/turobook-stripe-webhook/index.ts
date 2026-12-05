// Receives Stripe events and is the ONLY thing that writes turobook_subscriptions. Deploy with JWT verification OFF:
// Stripe has no Supabase login, so every request is authenticated by its signature instead.
import { verifyStripeSignature, subscriptionArgs } from '../_shared/billing.js';
import { json, secret, stripe, rpc } from '../_shared/http.js';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const raw = await req.text();
  if (!(await verifyStripeSignature(raw, req.headers.get('stripe-signature'), await secret('stripe_webhook_secret', 'STRIPE_WEBHOOK_SECRET')))) return json({ error: 'bad signature' }, 400);
  let event; try { event = JSON.parse(raw); } catch { return json({ error: 'bad body' }, 400); }
  try {
    const obj = event.data && event.data.object;
    if (event.type === 'checkout.session.completed' && obj && obj.mode === 'subscription' && obj.subscription) {
      const sub = await stripe(`subscriptions/${obj.subscription}`);      // fetch the full, current object rather than trust the event
      if (!sub.metadata || !sub.metadata.owner) sub.metadata = { ...(sub.metadata || {}), owner: obj.client_reference_id };
      const args = subscriptionArgs(sub, event.created); if (args) await rpc('turobook_apply_subscription', args);
    } else if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(event.type) && obj) {
      const args = subscriptionArgs(obj, event.created); if (args) await rpc('turobook_apply_subscription', args);
    }
    return json({ received: true });
  } catch (e) { console.error('webhook', event.type, (e as Error).message); return json({ error: 'failed' }, 500); }      // 500 makes Stripe retry
});
