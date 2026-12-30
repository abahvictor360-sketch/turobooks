<?php
/* FinAcctBook API: Stripe (checkout, portal, webhook, admin setup). Same rules as the old Supabase functions in supabase/functions. */
if (!defined('TUROBOOK')) { http_response_code(404); exit; }

const PLAN_IDS = ['accounting', 'payroll'];
const INTERVALS = ['monthly', 'yearly'];
const LIVE_STATUSES = ['trialing', 'active', 'past_due'];
const TRIAL_DAYS = 14;
const WEBHOOK_EVENTS = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'];

function lookup_key(string $plan, string $interval): string { return "turobook_{$plan}_{$interval}"; }
function parse_lookup_key($key): ?array { return preg_match('/^turobook_(accounting|payroll)_(monthly|yearly)$/', (string)$key, $m) ? ['plan' => $m[1], 'interval' => $m[2]] : null; }
function is_uuid($s): bool { return (bool)preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', (string)$s); }
function webhook_url(): string { return site_url() . '/api/?r=billing/webhook'; }

function stripe_key(): ?string { return setting('stripe_secret_key') ?: ((string)cfg('stripe_secret_key', '') ?: null); }
function webhook_secret(): ?string { return setting('stripe_webhook_secret') ?: ((string)cfg('stripe_webhook_secret', '') ?: null); }

/* Stripe wants form encoding with bracketed nesting; http_build_query produces exactly that. Booleans must be 'true'/'false'. */
function stripe_with(string $key, string $path, string $method = 'GET', ?array $form = null): array {
    $ch = curl_init('https://api.stripe.com/v1/' . $path);
    $opts = [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30, CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $key], CURLOPT_CUSTOMREQUEST => $method];
    if ($form !== null) { $opts[CURLOPT_POSTFIELDS] = http_build_query($form, '', '&', PHP_QUERY_RFC3986); }
    curl_setopt_array($ch, $opts);
    $raw = curl_exec($ch); $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE); $err = curl_error($ch); curl_close($ch);
    if ($raw === false) throw new RuntimeException('Could not reach Stripe: ' . $err);
    $data = json_decode($raw, true);
    if ($status >= 400 || !is_array($data)) throw new RuntimeException(($data['error']['message'] ?? null) ?: "Stripe $status");
    return $data;
}
function stripe_call(string $path, string $method = 'GET', ?array $form = null): array {
    $k = stripe_key(); if (!$k) fail(503, 'Billing is not set up yet.', 'no_stripe');
    return stripe_with($k, $path, $method, $form);
}

/* Stripe-Signature: t=timestamp,v1=hmac(secret, "t.rawBody"). Rejects a bad signature or one older than 5 minutes. */
function verify_stripe_signature(string $raw, string $header, string $secret, ?int $now = null, int $tolerance = 300): bool {
    if ($raw === '' || $header === '' || $secret === '') return false;
    $t = null; $sigs = [];
    foreach (explode(',', $header) as $part) { $kv = explode('=', trim($part), 2); if (count($kv) !== 2) continue; if ($kv[0] === 't') $t = $kv[1]; elseif ($kv[0] === 'v1') $sigs[] = $kv[1]; }
    if ($t === null || !ctype_digit($t) || !$sigs || abs(($now ?? time()) - (int)$t) > $tolerance) return false;
    $expected = hash_hmac('sha256', $t . '.' . $raw, $secret);
    foreach ($sigs as $s) if (hash_equals($expected, $s)) return true;
    return false;
}

function stripe_time($s): ?string { return is_numeric($s) && $s > 0 ? gmdate('Y-m-d H:i:s', (int)$s) : null; }
/* A Stripe subscription object -> what to store. Null if it is not a FinAcctBook price. */
function subscription_args(array $sub, $eventCreated): ?array {
    $item = $sub['items']['data'][0] ?? null; $kind = parse_lookup_key($item['price']['lookup_key'] ?? null);
    if (!$kind) return null;
    $customer = is_string($sub['customer'] ?? null) ? $sub['customer'] : ($sub['customer']['id'] ?? null);
    return ['owner' => is_uuid($sub['metadata']['owner'] ?? '') ? $sub['metadata']['owner'] : null, 'customer' => $customer, 'subscription' => $sub['id'] ?? null,
        'plan' => $kind['plan'], 'status' => (string)($sub['status'] ?? 'none'), 'interval' => $kind['interval'], 'trial_end' => stripe_time($sub['trial_end'] ?? null),
        'period_end' => stripe_time($sub['current_period_end'] ?? ($item['current_period_end'] ?? null)), 'cancel' => !empty($sub['cancel_at_period_end']) ? 1 : 0,
        'event_at' => stripe_time($eventCreated) ?? now()];
}
/* Older events never overwrite newer ones. The owner comes from the subscription metadata, else from the customer on file. */
function apply_subscription(array $a): bool {
    $pdo = db(); $pdo->beginTransaction();
    try {
        $who = $a['owner'];
        if (!$who && $a['customer']) { $r = one('SELECT owner FROM turobook_subscriptions WHERE stripe_customer_id = ?', [$a['customer']]); $who = $r['owner'] ?? null; }
        if (!$who || !one('SELECT id FROM turobook_users WHERE id = ?', [$who])) { $pdo->rollBack(); return false; }
        $cur = one('SELECT event_at, stripe_customer_id FROM turobook_subscriptions WHERE owner = ? FOR UPDATE', [$who]);
        if ($cur && $cur['event_at'] > $a['event_at']) { $pdo->rollBack(); return false; }
        $vals = [$a['plan'], $a['status'], $a['interval'], $a['customer'] ?: ($cur['stripe_customer_id'] ?? null), $a['subscription'], $a['trial_end'], $a['period_end'], $a['cancel'], $a['event_at']];
        if ($cur) q('UPDATE turobook_subscriptions SET plan=?, status=?, billing_interval=?, stripe_customer_id=?, stripe_subscription_id=?, trial_end=?, current_period_end=?, cancel_at_period_end=?, event_at=? WHERE owner=?', array_merge($vals, [$who]));
        else q('INSERT INTO turobook_subscriptions (plan, status, billing_interval, stripe_customer_id, stripe_subscription_id, trial_end, current_period_end, cancel_at_period_end, event_at, owner) VALUES (?,?,?,?,?,?,?,?,?,?)', array_merge($vals, [$who]));
        $pdo->commit(); return true;
    } catch (Throwable $e) { $pdo->rollBack(); throw $e; }
}
function plan_of(string $owner): ?string {
    $r = one('SELECT plan, status FROM turobook_subscriptions WHERE owner = ?', [$owner]);
    return $r && $r['plan'] && in_array($r['status'], LIVE_STATUSES, true) ? $r['plan'] : null;
}

/* ---------- Routes ---------- */
function billing_checkout(): void {
    $u = require_user(); if (!$u['email_verified_at']) fail(401, 'Confirm your email first.');
    $b = body(); $plan = $b['plan'] ?? ''; $interval = $b['interval'] ?? '';
    if (!in_array($plan, PLAN_IDS, true) || !in_array($interval, INTERVALS, true)) fail(400, 'Choose a plan and a billing period.');
    $row = one('SELECT * FROM turobook_subscriptions WHERE owner = ?', [$u['id']]);
    if ($row && $row['stripe_subscription_id'] && in_array($row['status'], LIVE_STATUSES, true)) fail(409, 'already_subscribed');
    try {
        $prices = stripe_call('prices?active=true&lookup_keys[]=' . lookup_key($plan, $interval));
        $price = $prices['data'][0] ?? null; if (!$price) fail(503, 'That plan is not set up in Stripe yet.');
        $customer = $row['stripe_customer_id'] ?? null;
        if (!$customer) {
            $c = stripe_call('customers', 'POST', ['email' => $u['email'], 'metadata' => ['owner' => $u['id']]]); $customer = $c['id'];
            q('INSERT INTO turobook_subscriptions (owner, stripe_customer_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE stripe_customer_id = COALESCE(stripe_customer_id, VALUES(stripe_customer_id))', [$u['id'], $customer]);
        }
        $subData = ['metadata' => ['owner' => $u['id'], 'plan' => $plan]];
        if (!($row['stripe_subscription_id'] ?? null)) $subData['trial_period_days'] = TRIAL_DAYS;   // one free trial per account
        $s = stripe_call('checkout/sessions', 'POST', ['mode' => 'subscription', 'customer' => $customer, 'client_reference_id' => $u['id'], 'allow_promotion_codes' => 'true',
            'line_items' => [['price' => $price['id'], 'quantity' => 1]], 'subscription_data' => $subData,
            'success_url' => site_url() . '/app/?billing=success#/billing', 'cancel_url' => site_url() . '/app/?billing=cancelled#/billing']);
        out(['url' => $s['url']]);
    } catch (RuntimeException $e) { error_log('turobook checkout: ' . $e->getMessage()); fail(500, 'Could not start checkout. Please try again.'); }
}
function billing_portal(): void {
    $u = require_user();
    $row = one('SELECT stripe_customer_id FROM turobook_subscriptions WHERE owner = ?', [$u['id']]);
    if (!$row || !$row['stripe_customer_id']) fail(404, 'no_customer');
    try {
        $form = ['customer' => $row['stripe_customer_id'], 'return_url' => site_url() . '/app/#/billing'];
        if ($conf = setting('portal_configuration')) $form['configuration'] = $conf;
        out(['url' => stripe_call('billing_portal/sessions', 'POST', $form)['url']]);
    } catch (RuntimeException $e) { error_log('turobook portal: ' . $e->getMessage()); fail(500, 'Could not open billing. Please try again.'); }
}
function billing_webhook(): void {
    $raw = file_get_contents('php://input');
    $secret = webhook_secret();
    if (!$secret || !verify_stripe_signature($raw, (string)($_SERVER['HTTP_STRIPE_SIGNATURE'] ?? ''), $secret)) out(['error' => 'bad signature'], 400);
    $event = json_decode($raw, true); if (!is_array($event)) out(['error' => 'bad body'], 400);
    try {
        $obj = $event['data']['object'] ?? null; $type = $event['type'] ?? '';
        if ($type === 'checkout.session.completed' && ($obj['mode'] ?? '') === 'subscription' && !empty($obj['subscription'])) {
            $sub = stripe_call('subscriptions/' . rawurlencode($obj['subscription']));     // fetch the current object rather than trust the event
            if (empty($sub['metadata']['owner'])) $sub['metadata']['owner'] = $obj['client_reference_id'] ?? null;
            if ($a = subscription_args($sub, $event['created'] ?? null)) apply_subscription($a);
        } elseif (in_array($type, ['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'], true) && $obj) {
            if ($a = subscription_args($obj, $event['created'] ?? null)) apply_subscription($a);
        }
        out(['received' => true]);
    } catch (Throwable $e) { error_log('turobook webhook ' . ($event['type'] ?? '') . ': ' . $e->getMessage()); out(['error' => 'failed'], 500); }   // 500 makes Stripe retry
}

/* ---------- Admin: connect Stripe from the Admin page ---------- */
function stripe_status(): array {
    $st = all_settings(); $key = setting('stripe_secret_key');
    return ['connected' => (bool)$key, 'mode' => $st['key_mode'] ?? null, 'last4' => $st['key_last4'] ?? null, 'account' => $st['account_name'] ?? null,
        'fromEnvironment' => !$key && (string)cfg('stripe_secret_key', '') !== '', 'products' => !empty($st['setup_done']), 'prices' => (int)($st['price_count'] ?? 0),
        'webhook' => !empty($st['webhook_endpoint']) && (bool)setting('stripe_webhook_secret'), 'webhookExists' => !empty($st['webhook_endpoint']), 'webhookUrl' => webhook_url(),
        'portal' => !empty($st['portal_configuration']), 'setupAt' => $st['setup_at'] ?? null];
}
function price_defs($plans, $discount): array {
    if (!is_array($plans) || !$plans || count($plans) > 5) throw new InvalidArgumentException('No plans to set up.');
    $d = (float)$discount; if (!($d >= 0 && $d < 1)) throw new InvalidArgumentException('The yearly discount is not valid.');
    $out = [];
    foreach ($plans as $p) {
        $price = $p['price'] ?? null;
        if (!is_array($p) || !in_array($p['id'] ?? '', PLAN_IDS, true) || !is_string($p['name'] ?? null) || trim($p['name']) === '' || !is_numeric($price) || $price < 1 || $price > 10000) throw new InvalidArgumentException('A plan is not valid.');
        foreach ([['monthly', 'month', $price], ['yearly', 'year', round($price * 12 * (1 - $d))]] as [$interval, $si, $dollars])
            $out[] = ['plan' => $p['id'], 'name' => mb_substr(trim($p['name']), 0, 60), 'interval' => $interval, 'stripeInterval' => $si, 'cents' => (int)round($dollars * 100), 'lookup' => lookup_key($p['id'], $interval)];
    }
    return $out;
}
function admin_stripe(): void {
    require_admin(); $b = body();
    try {
        switch ($b['action'] ?? '') {
            case 'status': out(stripe_status());
            case 'save_key': {
                $key = trim((string)($b['key'] ?? ''));
                if (!preg_match('/^(sk|rk)_(test|live)_[A-Za-z0-9]{16,}$/', $key)) fail(400, 'That does not look like a Stripe secret key (it starts with sk_test_ or sk_live_).');
                try { $acct = stripe_with($key, 'account'); } catch (RuntimeException $e) { fail(400, 'Stripe did not accept that key: ' . $e->getMessage()); }
                $mode = strpos($key, '_live_') !== false ? 'live' : 'test'; $prev = all_settings();
                set_setting('stripe_secret_key', $key, true);
                if ((!empty($prev['account_id']) && $prev['account_id'] !== $acct['id']) || (!empty($prev['key_mode']) && $prev['key_mode'] !== $mode)) {
                    clear_settings(['setup_done', 'price_count', 'webhook_endpoint', 'portal_configuration', 'setup_at', 'stripe_webhook_secret']);   // a different account or mode: start over
                }
                $name = $acct['settings']['dashboard']['display_name'] ?? ($acct['business_profile']['name'] ?? ($acct['email'] ?? $acct['id']));
                set_setting('key_mode', $mode); set_setting('key_last4', substr($key, -4)); set_setting('account_id', $acct['id']); set_setting('account_name', (string)$name);
                out(stripe_status());
            }
            case 'setup': {
                $key = setting('stripe_secret_key'); if (!$key) fail(400, 'Save your Stripe secret key first.');
                try { $defs = price_defs($b['plans'] ?? null, $b['discount'] ?? 0); } catch (InvalidArgumentException $e) { fail(400, $e->getMessage()); }
                $log = []; $products = []; $priceIds = [];
                foreach ($defs as $d) {
                    if (!isset($products[$d['plan']])) {
                        try { $found = stripe_with($key, 'products/search?query=' . rawurlencode("metadata['turobook_plan']:'{$d['plan']}' AND active:'true'")); } catch (RuntimeException $e) { $found = ['data' => []]; }
                        $p = $found['data'][0] ?? stripe_with($key, 'products', 'POST', ['name' => 'FinAcctBook ' . $d['name'], 'metadata' => ['turobook_plan' => $d['plan']]]);
                        $products[$d['plan']] = $p['id']; $priceIds[$p['id']] = []; $log[] = (isset($found['data'][0]) ? 'Found' : 'Created') . ' product FinAcctBook ' . $d['name'];
                    }
                    $have = stripe_with($key, 'prices?active=true&lookup_keys[]=' . $d['lookup']); $price = $have['data'][0] ?? null;
                    $newPrice = ['product' => $products[$d['plan']], 'currency' => 'cad', 'unit_amount' => $d['cents'], 'recurring' => ['interval' => $d['stripeInterval']], 'lookup_key' => $d['lookup'], 'metadata' => ['turobook_plan' => $d['plan']]];
                    if ($price && ((int)$price['unit_amount'] !== $d['cents'] || $price['currency'] !== 'cad')) {
                        $price = stripe_with($key, 'prices', 'POST', $newPrice + ['transfer_lookup_key' => 'true']); $log[] = "Updated price {$d['lookup']} to CAD " . ($d['cents'] / 100);
                    } elseif (!$price) {
                        $price = stripe_with($key, 'prices', 'POST', $newPrice); $log[] = "Created price {$d['lookup']}: CAD " . ($d['cents'] / 100) . " per {$d['stripeInterval']}";
                    } else $log[] = "Price {$d['lookup']} is already right";
                    $priceIds[$products[$d['plan']]][] = $price['id'];
                }
                $portal = ['business_profile' => ['headline' => 'Manage your FinAcctBook subscription'], 'features' => [
                    'invoice_history' => ['enabled' => 'true'], 'payment_method_update' => ['enabled' => 'true'], 'customer_update' => ['enabled' => 'true', 'allowed_updates' => ['email']],
                    'subscription_cancel' => ['enabled' => 'true', 'mode' => 'at_period_end'],
                    'subscription_update' => ['enabled' => 'true', 'default_allowed_updates' => ['price'], 'proration_behavior' => 'create_prorations',
                        'products' => array_map(fn($prod, $prices) => ['product' => $prod, 'prices' => $prices], array_keys($priceIds), array_values($priceIds))]]];
                $conf = null; $existing = setting('portal_configuration');
                if ($existing) { try { $conf = stripe_with($key, 'billing_portal/configurations/' . rawurlencode($existing), 'POST', $portal); } catch (RuntimeException $e) { $conf = null; } }
                if (!$conf) $conf = stripe_with($key, 'billing_portal/configurations', 'POST', $portal);
                set_setting('portal_configuration', $conf['id']); $log[] = 'Customer portal set up';
                $hooks = stripe_with($key, 'webhook_endpoints?limit=100'); $mine = null;
                foreach ($hooks['data'] as $h) if (($h['url'] ?? '') === webhook_url()) { $mine = $h; break; }
                $needsSecret = false;
                if ($mine && setting('stripe_webhook_secret')) { set_setting('webhook_endpoint', $mine['id']); $log[] = 'Webhook already connected'; }
                elseif ($mine) { set_setting('webhook_endpoint', $mine['id']); $needsSecret = true; $log[] = 'Webhook exists in Stripe but its signing secret is not saved here'; }
                else {
                    $h = stripe_with($key, 'webhook_endpoints', 'POST', ['url' => webhook_url(), 'enabled_events' => WEBHOOK_EVENTS, 'description' => 'FinAcctBook billing']);
                    set_setting('stripe_webhook_secret', $h['secret'], true); set_setting('webhook_endpoint', $h['id']); $log[] = 'Webhook created and its signing secret saved';
                }
                set_setting('setup_done', '1'); set_setting('price_count', (string)count($defs)); set_setting('setup_at', gmdate('c'));
                out(stripe_status() + ['log' => $log, 'webhookNeedsSecret' => $needsSecret]);
            }
            case 'save_webhook_secret': {
                $s = trim((string)($b['secret'] ?? ''));
                if (!preg_match('#^whsec_[A-Za-z0-9+/=_-]{16,}$#', $s)) fail(400, 'That does not look like a webhook signing secret (it starts with whsec_).');
                set_setting('stripe_webhook_secret', $s, true); out(stripe_status());
            }
            case 'remove': clear_settings(); out(stripe_status());
            default: fail(400, 'Unknown action');
        }
    } catch (RuntimeException $e) { error_log('turobook admin-stripe: ' . $e->getMessage()); fail(500, 'Stripe: ' . $e->getMessage()); }
}
