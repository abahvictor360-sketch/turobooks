<?php
/* FinAcctBook API: shared helpers (database, JSON, sessions, rate limits, email, encryption). Included by api/index.php only. */
if (!defined('TUROBOOK')) { http_response_code(404); exit; }

final class ApiError extends Exception {
    public $status; public $code_;
    public function __construct(int $status, string $message, string $code = '') { parent::__construct($message); $this->status = $status; $this->code_ = $code; }
}
function fail(int $status, string $message, string $code = ''): void { throw new ApiError($status, $message, $code); }

function cfg(string $key, $default = null) {
    static $c = null;
    if ($c === null) {
        $file = __DIR__ . '/../config.php';
        if (!is_file($file)) fail(503, 'The server is not set up yet: copy api/config.sample.php to api/config.php and fill it in.', 'not_configured');
        $c = require $file;
    }
    return array_key_exists($key, $c) ? $c[$key] : $default;
}

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $d = cfg('db');
    try {
        $pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $d['host'], (int)($d['port'] ?? 3306), $d['name']), $d['user'], $d['pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec("SET time_zone = '+00:00'");
    } catch (PDOException $e) {
        error_log('turobook db: ' . $e->getMessage());
        fail(503, 'The database is not reachable. Check the settings in api/config.php.', 'db_unavailable');
    }
    return $pdo;
}
function q(string $sql, array $args = []): PDOStatement { $s = db()->prepare($sql); $s->execute($args); return $s; }
function one(string $sql, array $args = []): ?array { $r = q($sql, $args)->fetch(); return $r ?: null; }

function out($body, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}
function body(): array {
    static $b = null;
    if ($b === null) { $raw = file_get_contents('php://input'); $b = $raw === '' ? [] : json_decode($raw, true); if (!is_array($b)) fail(400, 'The request body is not valid JSON.'); }
    return $b;
}
function str_in(array $b, string $k, int $max = 254): string { $v = isset($b[$k]) && is_scalar($b[$k]) ? trim((string)$b[$k]) : ''; return mb_substr($v, 0, $max); }

function now(): string { return gmdate('Y-m-d H:i:s'); }
function later(int $seconds): string { return gmdate('Y-m-d H:i:s', time() + $seconds); }
function iso(?string $dt): ?string { return $dt ? str_replace(' ', 'T', $dt) . 'Z' : null; }
function uuid(): string { $b = random_bytes(16); $b[6] = chr((ord($b[6]) & 0x0f) | 0x40); $b[8] = chr((ord($b[8]) & 0x3f) | 0x80); return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4)); }
function token(): string { return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '='); }
function client_ip(): string { return substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45); }
function https(): bool { return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https'); }
function site_url(): string { return rtrim((string)cfg('site_url', ''), '/'); }

/* ---------- Validation (same rules as auth.js in the browser) ---------- */
function valid_email(string $e): bool { return strlen($e) <= 254 && (bool)preg_match('/^[^@\s]+@[^@\s]+\.[^@\s]+$/', $e); }
function password_problem(string $pw): ?string {
    if (strlen($pw) < 8) return 'Use at least 8 characters.';
    if (strlen($pw) > 72) return 'Use 72 characters or fewer.';
    if (!preg_match('/[A-Za-z]/', $pw) || !preg_match('/[0-9]/', $pw)) return 'Include at least one letter and one number.';
    return null;
}

/* ---------- Rate limits ---------- */
function limit(string $bucket, int $max, int $windowSec): void {
    if (random_int(1, 50) === 1) q('DELETE FROM turobook_rate_limits WHERE at < ?', [later(-86400)]);
    $n = (int)one('SELECT COUNT(*) AS n FROM turobook_rate_limits WHERE bucket = ? AND at > ?', [$bucket, later(-$windowSec)])['n'];
    if ($n >= $max) fail(429, 'Too many attempts. Wait a few minutes and try again.', 'rate_limit');
    q('INSERT INTO turobook_rate_limits (bucket, at) VALUES (?, ?)', [$bucket, now()]);
}

/* ---------- Sessions (HttpOnly cookie; the database stores only its hash) ---------- */
const SESSION_COOKIE = 'tb_session';
function set_session_cookie(string $value, int $expires): void {
    setcookie(SESSION_COOKIE, $value, ['expires' => $expires, 'path' => '/', 'secure' => https(), 'httponly' => true, 'samesite' => 'Lax']);
}
function start_session(string $userId): void {
    $t = token(); $days = (int)cfg('session_days', 30);
    q('INSERT INTO turobook_sessions (token_hash, user_id, created_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
      [hash('sha256', $t), $userId, now(), later($days * 86400), client_ip(), substr((string)($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255)]);
    q('UPDATE turobook_users SET last_sign_in_at = ? WHERE id = ?', [now(), $userId]);
    set_session_cookie($t, time() + $days * 86400);
    if (random_int(1, 20) === 1) q('DELETE FROM turobook_sessions WHERE expires_at < ?', [now()]);
}
function end_session(): void {
    $t = $_COOKIE[SESSION_COOKIE] ?? '';
    if ($t !== '') q('DELETE FROM turobook_sessions WHERE token_hash = ?', [hash('sha256', $t)]);
    set_session_cookie('', time() - 3600);
}
function current_user(): ?array {
    static $u = false;
    if ($u !== false) return $u;
    $t = $_COOKIE[SESSION_COOKIE] ?? '';
    $u = ($t === '' || strlen($t) > 100) ? null : one('SELECT u.* FROM turobook_sessions s JOIN turobook_users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?', [hash('sha256', $t), now()]);
    return $u;
}
function require_user(): array { $u = current_user(); if (!$u) fail(401, 'Please sign in again.', 'not_signed_in'); return $u; }
function is_admin(?array $u): bool {
    return $u && $u['email_verified_at'] && (bool)one('SELECT 1 AS ok FROM turobook_admins WHERE email = ?', [strtolower($u['email'])]);
}
function require_admin(): array { $u = require_user(); if (!is_admin($u)) fail(403, 'Admins only.', 'forbidden'); return $u; }

/* ---------- One-time emailed links ---------- */
function issue_token(string $userId, string $purpose, int $ttl): string {
    q('DELETE FROM turobook_tokens WHERE user_id = ? AND purpose = ? AND used_at IS NULL', [$userId, $purpose]);
    $t = token();
    q('INSERT INTO turobook_tokens (token_hash, user_id, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?)', [hash('sha256', $t), $userId, $purpose, later($ttl), now()]);
    return $t;
}
function take_token(string $t, string $purpose, bool $consume = true): ?array {
    if ($t === '' || strlen($t) > 100) return null;
    $row = one('SELECT * FROM turobook_tokens WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?', [hash('sha256', $t), $purpose, now()]);
    if ($row && $consume) q('UPDATE turobook_tokens SET used_at = ? WHERE token_hash = ?', [now(), $row['token_hash']]);
    return $row;
}

/* ---------- Email ---------- */
function send_mail(string $to, string $subject, string $text): bool {
    if (cfg('mail_transport', 'mail') === 'log') { error_log("turobook mail to $to: $subject\n$text"); return true; }
    $from = (string)cfg('mail_from', ''); $name = (string)cfg('mail_from_name', 'FinAcctBook');
    $headers = ['From' => sprintf('%s <%s>', '=?UTF-8?B?' . base64_encode($name) . '?=', $from), 'Reply-To' => $from, 'MIME-Version' => '1.0', 'Content-Type' => 'text/plain; charset=UTF-8', 'X-Mailer' => 'FinAcctBook'];
    $ok = @mail($to, '=?UTF-8?B?' . base64_encode($subject) . '?=', $text, $headers, $from ? '-f' . $from : '');
    if (!$ok) error_log("turobook: mail() failed for $to");
    return $ok;
}

/* ---------- Encryption for secrets saved from the Admin page ---------- */
function app_key(): string {
    $k = (string)cfg('app_key', '');
    if (!preg_match('/^[0-9a-f]{64}$/i', $k)) fail(500, 'Set app_key in api/config.php first (64 hexadecimal characters).', 'no_app_key');
    return hex2bin($k);
}
function seal(string $plain): string { $n = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES); return base64_encode($n . sodium_crypto_secretbox($plain, $n, app_key())); }
function unseal(string $sealed): ?string {
    $raw = base64_decode($sealed, true); if ($raw === false || strlen($raw) <= SODIUM_CRYPTO_SECRETBOX_NONCEBYTES) return null;
    $p = sodium_crypto_secretbox_open(substr($raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), substr($raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), app_key());
    return $p === false ? null : $p;
}
function setting(string $name): ?string {
    $r = one('SELECT value, is_secret FROM turobook_settings WHERE name = ?', [$name]); if (!$r) return null;
    return $r['is_secret'] ? unseal($r['value']) : $r['value'];
}
function set_setting(string $name, string $value, bool $secret = false): void {
    q('INSERT INTO turobook_settings (name, value, is_secret, updated_at) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), is_secret = VALUES(is_secret), updated_at = VALUES(updated_at)',
      [$name, $secret ? seal($value) : $value, $secret ? 1 : 0, now()]);
}
function clear_settings(?array $names = null): void {
    if ($names === null) { q('DELETE FROM turobook_settings'); return; }
    if ($names) q('DELETE FROM turobook_settings WHERE name IN (' . implode(',', array_fill(0, count($names), '?')) . ')', $names);
}
function all_settings(): array { $o = []; foreach (q('SELECT name, value FROM turobook_settings WHERE is_secret = 0')->fetchAll() as $r) $o[$r['name']] = $r['value']; return $o; }
