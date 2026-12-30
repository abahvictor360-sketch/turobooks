/* FinAcctBook web server for Node.js hosting (Hostinger "Node.js app", Render, Railway, a VPS).
   Serves the static site with clean links (/login -> login.html) and security headers. No dependencies.
   Accounts and data use Supabase. The values in app/config.js work as they are; environment variables (or a .env file next to
   this one) override them without editing code. See .env.example. Start: npm start
     SUPABASE_URL, SUPABASE_ANON_KEY   your Supabase project address and its PUBLIC anon key (never the service_role key)
     REQUIRE_SUBSCRIPTION              true: only accounts with a live subscription can use the books
     PORT                              set by the host */
'use strict';
const http = require('http'), crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;

/* .env support without a dependency: KEY=value lines; real environment variables win. */
function loadEnv(file) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line); if (!m || line.trim().startsWith('#')) continue;
    let v = m[2]; if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1); else v = v.replace(/\s+#.*$/, '');
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadEnv(path.join(ROOT, '.env'));
const PORT = Number(process.env.PORT) || 3000;

/* Browser settings from the environment. Only public values ever reach the browser; a service_role key is refused. */
function jwtRole(key) { try { return JSON.parse(Buffer.from(String(key).split('.')[1], 'base64url').toString()).role; } catch { return null; } }
function browserConfig(env) {
  const out = {};
  if (env.SUPABASE_URL) {
    if (!/^https:\/\/[^\s/]+\/?$/i.test(env.SUPABASE_URL.trim())) throw new Error('SUPABASE_URL must look like https://YOUR-PROJECT.supabase.co');
    out.supabaseUrl = env.SUPABASE_URL.trim().replace(/\/$/, '');
  }
  if (env.SUPABASE_ANON_KEY) {
    const k = env.SUPABASE_ANON_KEY.trim();
    if (jwtRole(k) === 'service_role' || /^sb_secret_/.test(k)) throw new Error('SUPABASE_ANON_KEY is a secret (service_role) key. Use the anon / publishable key: the browser can see it.');
    out.supabaseAnonKey = k;
  }
  if (env.REQUIRE_SUBSCRIPTION) out.requireSubscription = /^(1|true|yes|on)$/i.test(env.REQUIRE_SUBSCRIPTION.trim());
  if (out.supabaseUrl || out.supabaseAnonKey) out.apiUrl = '';      // this server has no PHP API: always Supabase
  return out;
}
let CONFIG = {};
try { CONFIG = browserConfig(process.env); } catch (e) { console.error('Configuration error:', e.message); process.exit(1); }
const CONFIG_JS = path.join(ROOT, 'app', 'config.js');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf' };
/* Project files that are not part of the website. */
const PRIVATE = /^\/(database|docs|tests|scripts|supabase|design-system|admin|api|downloads|dist|node_modules|\.git|\.claude)(\/|$)|^\/(README\.md|vercel\.json|package(-lock)?\.json|server\.js|\.htaccess|\.gitignore|\.env[^/]*)$/;
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin' };

function send(res, status, body, type, extra) {
  res.writeHead(status, { ...HEADERS, 'Content-Type': type || 'text/plain; charset=utf-8', ...(extra || {}) });
  res.end(body);
}
/* Pages, scripts and styles are re-checked on every load (an unchanged file costs only a 304), so a browser never mixes files from before and after a deploy. */
function file(res, p, method, seen) {
  fs.readFile(p, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    if (p === CONFIG_JS && Object.keys(CONFIG).length) buf = Buffer.concat([Buffer.from(`window.TUROBOOK_CONFIG = Object.assign(${JSON.stringify(CONFIG)}, window.TUROBOOK_CONFIG || {});\n`), buf]);
    const ext = path.extname(p).toLowerCase();
    const etag = `W/"${crypto.createHash('sha1').update(buf).digest('base64url')}"`, head = { ...HEADERS, ETag: etag, 'Cache-Control': ['.html', '.js', '.mjs', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=300' };
    if (seen && seen.split(',').some((x) => x.trim().replace(/^(W\/)?/, 'W/') === etag)) { res.writeHead(304, head); return res.end(); }
    res.writeHead(200, { ...head, 'Content-Type': TYPES[ext] || 'application/octet-stream' });
    res.end(method === 'HEAD' ? undefined : buf);
  });
}
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', null, { Allow: 'GET, HEAD' });
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(res, 400, 'Bad request'); }
  if (pathname.includes('\0') || PRIVATE.test(pathname)) return send(res, 404, 'Not found');
  const target = path.normalize(path.join(ROOT, pathname));
  if (target !== ROOT && !target.startsWith(ROOT + path.sep)) return send(res, 404, 'Not found');   // no ../ escapes

  /* Hide .html: /login.html -> /login, /index.html -> /, /app/index.html -> /app/ (the query string is kept). */
  if (/\.html$/i.test(pathname) && isFile(target)) {
    const clean = pathname.replace(/\.html$/i, '').replace(/(^|\/)index$/i, '$1');
    return send(res, 301, '', null, { Location: (clean || '/') + (new URL(req.url, 'http://x').search) });
  }

  if (isDir(target)) {
    if (!pathname.endsWith('/')) return send(res, 301, '', null, { Location: pathname + '/' });     // /app -> /app/ so relative assets load
    return isFile(path.join(target, 'index.html')) ? file(res, path.join(target, 'index.html'), req.method, req.headers['if-none-match']) : send(res, 404, 'Not found');
  }
  if (isFile(target)) return file(res, target, req.method, req.headers['if-none-match']);
  const clean = target.replace(/\/$/, '') + '.html';                                               // /login -> login.html
  if (isFile(clean)) return file(res, clean, req.method, req.headers['if-none-match']);
  send(res, 404, 'Not found');
});

if (require.main === module) server.listen(PORT, () => console.log(`FinAcctBook running on port ${PORT}`));
module.exports = server;
module.exports.browserConfig = browserConfig;
