// Builds one self-contained file per Edge Function (shared code inlined) so it can be pasted into the Supabase dashboard editor,
// which cannot bundle the ../_shared folder. Run: node supabase/build-dashboard-paste.mjs   Output: supabase/dashboard-paste/<function>.ts
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), fn = path.join(here, 'functions'), out = path.join(here, 'dashboard-paste');
const strip = (src) => src.replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '').replace(/^export\s+(?=(async\s+)?(function|const|let|class)\b)/gm, '').replace(/^export\s*\{[^}]*\};?\s*$/gm, '');
const shared = ['billing.js', 'stripe-admin.js', 'http.js'].map((f) => `// ---- shared/${f} ----\n${strip(fs.readFileSync(path.join(fn, '_shared', f), 'utf8'))}`).join('\n');
fs.mkdirSync(out, { recursive: true });
for (const name of fs.readdirSync(fn).filter((n) => n.startsWith('turobook-'))) {
  const src = fs.readFileSync(path.join(fn, name, 'index.ts'), 'utf8'), body = strip(src), uses = src.includes('../_shared/');
  fs.writeFileSync(path.join(out, name + '.ts'), `// ${name}: single-file build for the Supabase dashboard editor (generated; edit supabase/functions instead).\n${uses ? shared + '\n' : ''}// ---- ${name} ----\n${body}`);
}
console.log('built', fs.readdirSync(out).join(', '));
