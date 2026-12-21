#!/usr/bin/env bash
# Builds dist/turobook-hostinger.zip: the website + PHP API, ready to upload to public_html on Hostinger (or any PHP + MySQL host),
# with app/config.js switched to the PHP API. Also copies the database file to dist/turobook-mysql.sql.
# Usage: bash scripts/build-hostinger.sh
set -euo pipefail
cd "$(dirname "$0")/.."
out=dist; stage="$out/site"
rm -rf "$stage" "$out/turobook-hostinger.zip"; mkdir -p "$stage"
# Website files only: no tests, docs, Supabase functions, local admin console, or database password.
rsync -a --exclude='.git' --exclude='.claude' --exclude='dist' --exclude='node_modules' --exclude='tests' --exclude='docs' --exclude='supabase' \
  --exclude='scripts' --exclude='design-system' --exclude='admin' --exclude='database' --exclude='README.md' --exclude='vercel.json' \
  --exclude='api/config.php' --exclude='.gitignore' ./ "$stage/"
# Point the app at the PHP API instead of Supabase.
sed -i "s#^  apiUrl: '',#  apiUrl: '/api/',#" "$stage/app/config.js"
grep -q "apiUrl: '/api/'" "$stage/app/config.js" || { echo "could not set apiUrl in app/config.js" >&2; exit 1; }
cp database/turobook-mysql.sql "$out/turobook-mysql.sql"
(cd "$stage" && zip -qr ../turobook-hostinger.zip . -x '*.DS_Store')
echo "Built $out/turobook-hostinger.zip and $out/turobook-mysql.sql"
