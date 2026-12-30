#!/usr/bin/env bash
# Builds the two ready-to-upload versions of FinAcctBook into dist/ (and copies them to downloads/):
#   turobook-supabase-node.zip  Node.js app (Hostinger "Node.js app", Render, a VPS). Accounts and data in Supabase. No env variables.
#   turobook-mysql-php.zip      PHP + MySQL website (Hostinger / cPanel web hosting, public_html). Needs api/config.php.
#   turobook-mysql.sql          The MySQL database for the PHP version (import in phpMyAdmin).
# Usage: bash scripts/build-packages.sh
set -euo pipefail
cd "$(dirname "$0")/.."
out=dist; mkdir -p "$out" downloads
COMMON=(--exclude='.git' --exclude='.claude' --exclude='dist' --exclude='downloads' --exclude='node_modules' --exclude='tests' --exclude='docs'
  --exclude='supabase' --exclude='scripts' --exclude='design-system' --exclude='admin' --exclude='database' --exclude='README.md' --exclude='vercel.json' --exclude='.gitignore')

# 1. Supabase + Node: no PHP API, no .htaccess, apiUrl left empty so the app uses Supabase.
s="$out/supabase-node"; rm -rf "$s"; mkdir -p "$s"
rsync -a "${COMMON[@]}" --exclude='api' --exclude='.htaccess' ./ "$s/"
grep -q "^  apiUrl: ''," "$s/app/config.js" || { echo "app/config.js must have apiUrl: '' for the Supabase build" >&2; exit 1; }
grep -q "supabaseUrl: 'https://" "$s/app/config.js" || { echo "app/config.js has no Supabase URL" >&2; exit 1; }
rm -f "$out/turobook-supabase-node.zip"; (cd "$s" && zip -qr ../turobook-supabase-node.zip .)

# 2. PHP + MySQL: no Node server; apiUrl points at the PHP API; never the real api/config.php.
m="$out/mysql-php"; rm -rf "$m"; mkdir -p "$m"
rsync -a "${COMMON[@]}" --exclude='api/config.php' --exclude='server.js' --exclude='package.json' ./ "$m/"
sed -i "s#^  apiUrl: '',#  apiUrl: '/api/',#" "$m/app/config.js"
grep -q "apiUrl: '/api/'" "$m/app/config.js" || { echo "could not set apiUrl for the MySQL build" >&2; exit 1; }
rm -f "$out/turobook-mysql-php.zip"; (cd "$m" && zip -qr ../turobook-mysql-php.zip .)
cp database/turobook-mysql.sql "$out/turobook-mysql.sql"

rm -f downloads/turobook-hostinger.zip
cp "$out/turobook-supabase-node.zip" "$out/turobook-mysql-php.zip" "$out/turobook-mysql.sql" downloads/
echo "Built: $out/turobook-supabase-node.zip  $out/turobook-mysql-php.zip  $out/turobook-mysql.sql (also in downloads/)"
