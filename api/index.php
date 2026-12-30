<?php
/* FinAcctBook API for PHP + MySQL hosting (Hostinger, cPanel, ...). Replaces Supabase: sign-in, each account's books, the admin
   pages, landing-page leads and Stripe billing. One entry point: /api/?r=<route>.
   The browser sends the session as an HttpOnly cookie. Every request that changes something must carry the header
   "X-Turobook: 1", which a page on another site cannot add without a CORS preflight this API never allows (CSRF protection). */
define('TUROBOOK', true);
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/stripe.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

$route = (string)($_GET['r'] ?? '');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

const ROUTES = [
    'GET auth/session' => 'auth_session', 'POST auth/signup' => 'auth_signup', 'POST auth/login' => 'auth_login', 'POST auth/logout' => 'auth_logout',
    'GET auth/verify' => 'auth_verify', 'POST auth/resend' => 'auth_resend', 'POST auth/forgot' => 'auth_forgot', 'POST auth/reset_check' => 'auth_reset_check', 'POST auth/reset' => 'auth_reset',
    'GET workspace' => 'workspace_get', 'POST workspace' => 'workspace_create', 'PUT workspace' => 'workspace_save',
    'GET subscription' => 'subscription_get',
    'GET admin/users' => 'admin_users', 'GET admin/workspace' => 'admin_workspace', 'GET admin/leads' => 'admin_leads', 'POST admin/stripe' => 'admin_stripe',
    'POST lead' => 'lead_create',
    'POST billing/checkout' => 'billing_checkout', 'POST billing/portal' => 'billing_portal', 'POST billing/webhook' => 'billing_webhook',
    'GET health' => 'health',
];

try {
    $fn = ROUTES["$method $route"] ?? null;
    if (!$fn) fail(404, 'Not found.');
    if ($method !== 'GET' && $route !== 'billing/webhook' && ($_SERVER['HTTP_X_TUROBOOK'] ?? '') !== '1') fail(403, 'Missing request header.', 'csrf');
    $fn();
} catch (ApiError $e) {
    out(['error' => $e->getMessage(), 'code' => $e->code_], $e->status);
} catch (Throwable $e) {
    error_log('turobook api ' . $route . ': ' . $e->getMessage());
    out(['error' => 'The server had a problem. Please try again shortly.', 'code' => 'server_error'], 500);
}

/* ---------- Health check: open /api/?r=health after uploading ---------- */
function health(): void {
    $ext = array_values(array_filter(['pdo_mysql', 'mbstring', 'sodium', 'curl', 'json'], fn($e) => !extension_loaded($e)));
    if ($ext) out(['ok' => false, 'missing_php_extensions' => $ext, 'php' => PHP_VERSION], 500);
    $tables = array_column(q("SHOW TABLES LIKE 'turobook\\_%'")->fetchAll(PDO::FETCH_NUM), 0);
    $need = ['turobook_users', 'turobook_sessions', 'turobook_tokens', 'turobook_workspaces', 'turobook_admins', 'turobook_leads', 'turobook_subscriptions', 'turobook_settings', 'turobook_rate_limits'];
    $missing = array_values(array_diff($need, $tables));
    out(['ok' => !$missing, 'database' => 'connected', 'missing_tables' => $missing, 'php' => PHP_VERSION, 'site_url' => site_url(),
         'email_confirmation' => (bool)cfg('require_email_confirmation', true), 'app_key_set' => (bool)preg_match('/^[0-9a-f]{64}$/i', (string)cfg('app_key', ''))], $missing ? 500 : 200);
}

/* ---------- Auth ---------- */
function user_json(array $u): array {
    return ['id' => $u['id'], 'email' => $u['email'], 'email_confirmed' => (bool)$u['email_verified_at'],
        'user_metadata' => ['business_name' => $u['business_name'] ?? '', 'owner_name' => $u['owner_name'] ?? '', 'plan' => $u['intended_plan'] ?? '', 'interval' => $u['intended_interval'] ?? 'monthly']];
}
function auth_session(): void { $u = current_user(); out($u ? ['user' => user_json($u), 'isAdmin' => is_admin($u)] : ['user' => null]); }

function send_verification(array $u): void {
    $t = issue_token($u['id'], 'verify', 3 * 86400);
    send_mail($u['email'], 'Confirm your FinAcctBook account', "Welcome to FinAcctBook.\n\nConfirm your email address to finish creating your account:\n" . site_url() . '/api/?r=auth/verify&token=' . $t
        . "\n\nThe link works for 3 days. If you did not sign up, ignore this email.");
}

function auth_signup(): void {
    $b = body(); $email = strtolower(str_in($b, 'email')); $pw = (string)($b['password'] ?? '');
    limit('signup:' . client_ip(), 10, 3600);
    if (!valid_email($email)) fail(400, 'Enter a valid email address.', 'invalid_email');
    if ($p = password_problem($pw)) fail(400, $p, 'weak_password');
    $business = str_in($b, 'business_name', 120); if ($business === '') fail(400, 'Enter your business name.');
    $plan = in_array($b['plan'] ?? '', PLAN_IDS, true) ? $b['plan'] : 'accounting'; $interval = ($b['interval'] ?? '') === 'yearly' ? 'yearly' : 'monthly';
    $confirm = (bool)cfg('require_email_confirmation', true);
    $existing = one('SELECT * FROM turobook_users WHERE email = ?', [$email]);
    if ($existing) {
        if ($confirm && !$existing['email_verified_at']) { send_verification($existing); out(['status' => 'confirm']); }   // never confirmed: send the link again
        fail(409, 'An account with this email already exists. Try signing in instead.', 'user_already_exists');
    }
    $id = uuid();
    q('INSERT INTO turobook_users (id, email, password_hash, email_verified_at, business_name, owner_name, intended_plan, intended_interval, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [$id, $email, password_hash($pw, PASSWORD_DEFAULT), $confirm ? null : now(), $business, str_in($b, 'owner_name', 120), $plan, $interval, now()]);
    $u = one('SELECT * FROM turobook_users WHERE id = ?', [$id]);
    if ($confirm) { send_verification($u); out(['status' => 'confirm']); }
    start_session($id); out(['status' => 'session', 'user' => user_json($u)]);
}

function auth_login(): void {
    $b = body(); $email = strtolower(str_in($b, 'email')); $pw = (string)($b['password'] ?? '');
    limit('login-ip:' . client_ip(), 30, 900); limit('login:' . $email, 10, 900);
    $u = $email !== '' ? one('SELECT * FROM turobook_users WHERE email = ?', [$email]) : null;
    if (!$u || !password_verify($pw, $u['password_hash'])) fail(400, 'Email or password is incorrect.', 'invalid_credentials');
    if (cfg('require_email_confirmation', true) && !$u['email_verified_at']) fail(403, 'Please confirm your email first. Check your inbox for the link.', 'email_not_confirmed');
    if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) q('UPDATE turobook_users SET password_hash = ? WHERE id = ?', [password_hash($pw, PASSWORD_DEFAULT), $u['id']]);
    start_session($u['id']); out(['status' => 'session', 'user' => user_json($u)]);
}

function auth_logout(): void { end_session(); out(['ok' => true]); }

/* The link in the confirmation email: confirms, signs the person in and opens the app. */
function auth_verify(): void {
    $row = take_token((string)($_GET['token'] ?? ''), 'verify');
    if (!$row) { header('Location: ' . site_url() . '/login?verified=expired'); exit; }
    q('UPDATE turobook_users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?', [now(), $row['user_id']]);
    start_session($row['user_id']);
    header('Location: ' . site_url() . '/app/'); exit;
}
function auth_resend(): void {
    $email = strtolower(str_in(body(), 'email')); limit('resend:' . client_ip(), 5, 3600);
    $u = valid_email($email) ? one('SELECT * FROM turobook_users WHERE email = ? AND email_verified_at IS NULL', [$email]) : null;
    if ($u) send_verification($u);
    out(['status' => 'sent']);
}

/* Always reports "sent" so the form cannot be used to find out which emails have accounts. */
function auth_forgot(): void {
    $email = strtolower(str_in(body(), 'email'));
    limit('forgot:' . client_ip(), 10, 3600);
    $u = valid_email($email) ? one('SELECT * FROM turobook_users WHERE email = ?', [$email]) : null;
    if ($u) {
        limit('forgot:' . $email, 5, 3600);
        $t = issue_token($u['id'], 'reset', 3600);
        send_mail($u['email'], 'Reset your FinAcctBook password', "Someone asked to reset the password for your FinAcctBook account.\n\nChoose a new password here:\n" . site_url() . '/reset?token=' . $t
            . "\n\nThe link works for 1 hour. If it was not you, ignore this email: your password stays the same.");
    }
    out(['status' => 'sent']);
}
function auth_reset_check(): void { out(['valid' => (bool)take_token(str_in(body(), 'token', 100), 'reset', false)]); }
function auth_reset(): void {
    $b = body(); $pw = (string)($b['password'] ?? '');
    if ($p = password_problem($pw)) fail(400, $p, 'weak_password');
    $row = take_token(str_in($b, 'token', 100), 'reset');
    if (!$row) fail(400, 'This reset link has expired. Request a new one from the log in page.', 'expired');
    q('UPDATE turobook_users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?', [password_hash($pw, PASSWORD_DEFAULT), now(), $row['user_id']]);
    q('DELETE FROM turobook_sessions WHERE user_id = ?', [$row['user_id']]);           // sign out everywhere else
    start_session($row['user_id']); out(['status' => 'ok']);
}

/* ---------- Books: one JSON document per account ---------- */
function decode_json(?string $s) { return $s === null ? null : json_decode($s, true); }
function workspace_get(): void {
    $u = require_user();
    $r = one('SELECT data, profile FROM turobook_workspaces WHERE owner = ?', [$u['id']]);
    out(['row' => $r ? ['data' => decode_json($r['data']), 'profile' => decode_json($r['profile'])] : null]);
}
function enc_json($v): ?string { return $v === null ? null : json_encode($v, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); }
function workspace_create(): void {
    $u = require_user(); $b = body();
    guard_payroll($u, null, $b['data'] ?? null);
    q('INSERT IGNORE INTO turobook_workspaces (owner, data, profile, updated_at) VALUES (?, ?, ?, ?)', [$u['id'], enc_json($b['data'] ?? null), enc_json($b['profile'] ?? null), now()]);
    out(['ok' => true]);
}
function workspace_save(): void {
    $u = require_user(); $b = body(); $sets = []; $args = [];
    if (array_key_exists('data', $b)) {
        $old = one('SELECT data FROM turobook_workspaces WHERE owner = ?', [$u['id']]);
        guard_payroll($u, $old ? decode_json($old['data']) : null, $b['data']);
        $sets[] = 'data = ?'; $args[] = enc_json($b['data']);
    }
    if (array_key_exists('profile', $b)) { $sets[] = 'profile = ?'; $args[] = enc_json($b['profile']); }
    if (!$sets) fail(400, 'Nothing to save.');
    $sets[] = 'updated_at = ?'; $args[] = now(); $args[] = $u['id'];
    $s = q('UPDATE turobook_workspaces SET ' . implode(', ', $sets) . ' WHERE owner = ?', $args);
    if ($s->rowCount() === 0 && !one('SELECT owner FROM turobook_workspaces WHERE owner = ?', [$u['id']])) fail(404, 'Your workspace row was not found.');
    out(['ok' => true]);
}
/* With enforce_plans on, payroll (employees, pay runs) can only CHANGE on a plan that includes it. Unchanged payroll is always fine. */
function guard_payroll(array $u, $old, $new): void {
    if (!cfg('enforce_plans', false) || plan_of($u['id']) === 'payroll' || is_admin($u)) return;
    $pick = fn($d, $k) => is_array($d) && isset($d[$k]) && is_array($d[$k]) ? $d[$k] : [];
    if ($old === null ? ($pick($new, 'employees') || $pick($new, 'payRuns')) : ($pick($new, 'employees') != $pick($old, 'employees') || $pick($new, 'payRuns') != $pick($old, 'payRuns')))
        fail(403, 'Payroll is not included in your plan', 'plan_required');
}

function subscription_get(): void {
    $u = require_user();
    $r = one('SELECT plan, status, billing_interval, trial_end, current_period_end, cancel_at_period_end, stripe_customer_id FROM turobook_subscriptions WHERE owner = ?', [$u['id']]);
    if ($r) { $r['trial_end'] = iso($r['trial_end']); $r['current_period_end'] = iso($r['current_period_end']); $r['cancel_at_period_end'] = (bool)$r['cancel_at_period_end']; }
    out(['subscription' => $r]);
}

/* ---------- Admin ---------- */
function admin_users(): void {
    require_admin(); $rows = [];
    foreach (q('SELECT w.owner, w.data, w.profile, w.updated_at, u.email, u.created_at, u.last_sign_in_at FROM turobook_workspaces w JOIN turobook_users u ON u.id = w.owner ORDER BY w.updated_at DESC')->fetchAll() as $r) {
        $d = decode_json($r['data']) ?: []; $p = decode_json($r['profile']) ?: [];
        $n = fn($k) => isset($d[$k]) && is_array($d[$k]) ? count($d[$k]) : 0;
        $rows[] = ['owner' => $r['owner'], 'email' => $r['email'], 'business_name' => (string)($p['businessName'] ?? ''), 'signed_up' => iso($r['created_at']), 'last_sign_in' => iso($r['last_sign_in_at']),
            'updated_at' => iso($r['updated_at']), 'transactions' => $n('transactions'), 'journals' => $n('journals'), 'vehicles' => $n('vehicles'), 'customers' => $n('customers'),
            'employees' => $n('employees'), 'bytes' => strlen((string)$r['data'])];
    }
    out($rows);
}
function admin_workspace(): void {
    require_admin();
    $owner = (string)($_GET['owner'] ?? ''); if (!is_uuid($owner)) fail(400, 'Unknown account.');
    $r = one('SELECT w.data, w.profile, u.email FROM turobook_workspaces w JOIN turobook_users u ON u.id = w.owner WHERE w.owner = ?', [$owner]);
    if (!$r) fail(404, 'That account has no books.');
    out(['row' => ['data' => decode_json($r['data']), 'profile' => decode_json($r['profile'])], 'email' => $r['email']]);
}
function admin_leads(): void { require_admin(); out(q('SELECT id, email, name, vehicles, plan, source, status, created_at FROM turobook_leads ORDER BY created_at DESC LIMIT 1000')->fetchAll()); }

/* ---------- Landing page leads: anyone may add one, nobody can read them back from the browser ---------- */
function lead_create(): void {
    $b = body(); limit('lead:' . client_ip(), 20, 3600);
    $email = strtolower(str_in($b, 'email')); if (!valid_email($email)) fail(400, 'Enter a valid email address.');
    $vehicles = in_array($b['vehicles'] ?? '', ['1', '2–5', '6–15', '16+'], true) ? $b['vehicles'] : null;
    $plan = in_array($b['plan'] ?? '', ['accounting', 'payroll'], true) ? $b['plan'] : 'accounting';
    try { q('INSERT INTO turobook_leads (id, email, name, vehicles, plan, source, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [uuid(), $email, str_in($b, 'name', 120) ?: null, $vehicles, $plan, 'landing', 'New', now()]); }
    catch (PDOException $e) { if ($e->errorInfo[1] ?? 0) { if ((int)$e->errorInfo[1] === 1062) out(['status' => 'duplicate'], 409); } throw $e; }
    out(['status' => 'created'], 201);
}
