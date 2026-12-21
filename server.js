/* Turobook web server for Node.js hosting (Hostinger "Node.js app", Render, Railway, a VPS).
   Serves the static site with clean links (/login -> login.html) and security headers. No dependencies.
   Accounts and data use Supabase, configured in app/config.js (public keys only), so no environment variables are needed.
   Optional: PORT (set by the host). Start: npm start */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf' };
/* Project files that are not part of the website. */
const PRIVATE = /^\/(database|docs|tests|scripts|supabase|design-system|admin|api|downloads|dist|node_modules|\.git|\.claude)(\/|$)|^\/(README\.md|vercel\.json|package(-lock)?\.json|server\.js|\.htaccess|\.gitignore)$/;
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin' };

function send(res, status, body, type, extra) {
  res.writeHead(status, { ...HEADERS, 'Content-Type': type || 'text/plain; charset=utf-8', ...(extra || {}) });
  res.end(body);
}
function file(res, p, method) {
  fs.readFile(p, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    const ext = path.extname(p).toLowerCase();
    res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300' });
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

  if (isDir(target)) {
    if (!pathname.endsWith('/')) return send(res, 301, '', null, { Location: pathname + '/' });     // /app -> /app/ so relative assets load
    return isFile(path.join(target, 'index.html')) ? file(res, path.join(target, 'index.html'), req.method) : send(res, 404, 'Not found');
  }
  if (isFile(target)) return file(res, target, req.method);
  const clean = target.replace(/\/$/, '') + '.html';                                               // /login -> login.html
  if (isFile(clean)) return file(res, clean, req.method);
  send(res, 404, 'Not found');
});

if (require.main === module) server.listen(PORT, () => console.log(`Turobook running on port ${PORT}`));
module.exports = server;
