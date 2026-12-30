// Admin-only: lets a FinAcctBook admin connect Stripe from the Admin page. Body: { action, ... } -> JSON.
//   status | save_key {key} | setup {plans, discount, tax} | set_tax {tax} | save_webhook_secret {secret} | remove
// The secret key and webhook secret go to Supabase Vault and are never returned. Only the last 4 characters and the mode are shown.
import { stripeForm } from '../_shared/billing.js';
import { WEBHOOK_EVENTS, validSecretKey, validWebhookSecret, keyMode, last4, priceDefs, taxDef, portalConfig } from '../_shared/stripe-admin.js';
import { cors, json, need, stripeWith, secret, rpc, allState, setState, clearState, isAdmin } from '../_shared/http.js';

const webhookUrl = () => `${need('SUPABASE_URL')}/functions/v1/${Deno.env.get('WEBHOOK_SLUG') || 'turobook-stripe-webhook'}`;
const savedKey = async () => { try { return (await rpc('turobook_secret_get', { p_name: 'stripe_secret_key' })) || null; } catch (_) { return null; } };
const hasHookSecret = async () => { try { return !!(await rpc('turobook_secret_get', { p_name: 'stripe_webhook_secret' })); } catch (_) { return false; } };

async function status() {
  const st = await allState(); const key = await savedKey();
  return {
    connected: !!key, mode: st.key_mode || null, last4: st.key_last4 || null, account: st.account_name || null,
    fromEnvironment: !key && !!Deno.env.get('STRIPE_SECRET_KEY'),
    products: !!st.setup_done, prices: st.price_count ? Number(st.price_count) : 0,
    webhook: !!st.webhook_endpoint && await hasHookSecret(), webhookExists: !!st.webhook_endpoint, webhookUrl: webhookUrl(),
    tax: st.tax_rate_id && st.tax_sig ? JSON.parse(st.tax_sig) : null, portal: !!st.portal_configuration, setupAt: st.setup_at || null,
  };
}

// Keeps one Stripe tax rate in step with the admin's setting. Checkout adds it to new subscriptions; existing ones keep what they started with.
async function syncTax(key: string, tax: { name: string; rate: number; inclusive: boolean } | null): Promise<string> {
  const st = await allState();
  if (!tax) { if (st.tax_rate_id) await clearState(['tax_rate_id', 'tax_sig']); return 'Tax is off: checkout adds no tax'; }
  const sig = JSON.stringify(tax), label = `${tax.name} ${tax.rate}% (${tax.inclusive ? 'included in the price' : 'added to the price'})`;
  if (st.tax_rate_id && st.tax_sig === sig) return `Tax is already right: ${label}`;
  // A Stripe tax rate's percentage cannot be changed, so a new setting means a new rate.
  const rate = await stripeWith(key, 'tax_rates', { method: 'POST', form: stripeForm({ display_name: tax.name, percentage: tax.rate, inclusive: tax.inclusive, metadata: { turobook: '1' } }) });
  await setState('tax_rate_id', rate.id); await setState('tax_sig', sig); return `Tax set: ${label}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    if (!(await isAdmin(req))) return json({ error: 'Admins only.' }, 403);
    const b = await req.json().catch(() => ({}));
    switch (b.action) {
      case 'status': return json(await status());
      case 'save_key': {
        const key = String(b.key || '').trim();
        if (!validSecretKey(key)) return json({ error: 'That does not look like a Stripe secret key (it starts with sk_test_ or sk_live_).' }, 400);
        let acct; try { acct = await stripeWith(key, 'account'); } catch (e) { return json({ error: `Stripe did not accept that key: ${(e as Error).message}` }, 400); }
        await rpc('turobook_secret_set', { p_name: 'stripe_secret_key', p_value: key });
        // A different Stripe account or mode means everything made earlier no longer applies.
        const prev = await allState();
        if (prev.account_id && prev.account_id !== acct.id || prev.key_mode && prev.key_mode !== keyMode(key)) {
          await clearState(['setup_done', 'price_count', 'webhook_endpoint', 'portal_configuration', 'setup_at', 'tax_rate_id', 'tax_sig']);
          try { await rpc('turobook_secret_delete', { p_name: 'stripe_webhook_secret' }); } catch (_) { /* none */ }
        }
        const name = (acct.settings && acct.settings.dashboard && acct.settings.dashboard.display_name) || acct.business_profile?.name || acct.email || acct.id;
        await setState('key_mode', keyMode(key)); await setState('key_last4', last4(key)); await setState('account_id', acct.id); await setState('account_name', name);
        return json(await status());
      }
      case 'setup': {
        const key = await savedKey(); if (!key) return json({ error: 'Save your Stripe secret key first.' }, 400);
        let defs, tax; try { defs = priceDefs(b.plans, b.discount); tax = taxDef(b.tax); } catch (e) { return json({ error: (e as Error).message }, 400); }
        const log: string[] = [];
        const products: Record<string, string> = {}; const priceIds: Record<string, string[]> = {};
        for (const d of defs) {
          if (!products[d.plan]) {
            const found = await stripeWith(key, `products/search?query=${encodeURIComponent(`metadata['turobook_plan']:'${d.plan}' AND active:'true'`)}`).catch(() => ({ data: [] }));
            const p = found.data[0] || await stripeWith(key, 'products', { method: 'POST', form: stripeForm({ name: `FinAcctBook ${d.name}`, metadata: { turobook_plan: d.plan } }) });
            products[d.plan] = p.id; priceIds[p.id] = []; log.push(`${found.data[0] ? 'Found' : 'Created'} product FinAcctBook ${d.name}`);
          }
          const have = await stripeWith(key, `prices?active=true&lookup_keys[]=${d.lookup}`);
          let price = have.data[0];
          if (price && (price.unit_amount !== d.cents || price.currency !== 'cad')) {
            // Stripe prices are immutable: a changed amount means a new price that takes over the lookup key.
            price = await stripeWith(key, 'prices', { method: 'POST', form: stripeForm({ product: products[d.plan], currency: 'cad', unit_amount: d.cents, recurring: { interval: d.stripeInterval }, lookup_key: d.lookup, transfer_lookup_key: true, metadata: { turobook_plan: d.plan } }) });
            log.push(`Updated price ${d.lookup} to CAD ${d.cents / 100}`);
          } else if (!price) {
            price = await stripeWith(key, 'prices', { method: 'POST', form: stripeForm({ product: products[d.plan], currency: 'cad', unit_amount: d.cents, recurring: { interval: d.stripeInterval }, lookup_key: d.lookup, metadata: { turobook_plan: d.plan } }) });
            log.push(`Created price ${d.lookup}: CAD ${d.cents / 100} per ${d.stripeInterval}`);
          } else log.push(`Price ${d.lookup} is already right`);
          priceIds[products[d.plan]].push(price.id);
        }
        if (b.tax !== undefined) log.push(await syncTax(key, tax || null));
        // Customer portal: switch plans, cancel at period end, update card, invoices.
        const portal = portalConfig(Object.entries(priceIds).map(([product, prices]) => ({ product, prices })));
        const st = await allState();
        let conf;
        if (st.portal_configuration) { try { conf = await stripeWith(key, `billing_portal/configurations/${st.portal_configuration}`, { method: 'POST', form: stripeForm(portal) }); } catch (_) { conf = null; } }
        if (!conf) conf = await stripeWith(key, 'billing_portal/configurations', { method: 'POST', form: stripeForm(portal) });
        await setState('portal_configuration', conf.id); log.push('Customer portal set up');
        // Webhook: created once; its signing secret is shown only at creation, so it goes straight into Vault.
        const hooks = await stripeWith(key, 'webhook_endpoints?limit=100');
        const url = webhookUrl(); const mine = hooks.data.find((h: { url: string }) => h.url === url);
        let webhookNeedsSecret = false;
        if (mine && await hasHookSecret()) { await setState('webhook_endpoint', mine.id); log.push('Webhook already connected'); }
        else if (mine) { await setState('webhook_endpoint', mine.id); webhookNeedsSecret = true; log.push('Webhook exists in Stripe but its signing secret is not saved here'); }
        else {
          const h = await stripeWith(key, 'webhook_endpoints', { method: 'POST', form: stripeForm({ url, enabled_events: WEBHOOK_EVENTS, description: 'FinAcctBook billing' }) });
          await rpc('turobook_secret_set', { p_name: 'stripe_webhook_secret', p_value: h.secret });
          await setState('webhook_endpoint', h.id); log.push('Webhook created and its signing secret saved');
        }
        await setState('setup_done', '1'); await setState('price_count', String(defs.length)); await setState('setup_at', new Date().toISOString());
        return json({ ...(await status()), log, webhookNeedsSecret });
      }
      case 'set_tax': {
        const key = await savedKey(); if (!key) return json({ error: 'Save your Stripe secret key first.' }, 400);
        let tax; try { tax = taxDef(b.tax); } catch (e) { return json({ error: (e as Error).message }, 400); }
        const line = await syncTax(key, tax); return json({ ...(await status()), log: [line] });
      }
      case 'save_webhook_secret': {
        const s = String(b.secret || '').trim();
        if (!validWebhookSecret(s)) return json({ error: 'That does not look like a webhook signing secret (it starts with whsec_).' }, 400);
        await rpc('turobook_secret_set', { p_name: 'stripe_webhook_secret', p_value: s });
        return json(await status());
      }
      case 'remove': {
        for (const n of ['stripe_secret_key', 'stripe_webhook_secret']) { try { await rpc('turobook_secret_delete', { p_name: n }); } catch (_) { /* none */ } }
        await clearState();
        return json(await status());
      }
      default: return json({ error: 'Unknown action' }, 400);
    }
  } catch (e) { console.error('admin-stripe', (e as Error).message); return json({ error: `Setup problem: ${(e as Error).message}` }, 500); }   // only admins reach this function, so the real reason is shown
});
