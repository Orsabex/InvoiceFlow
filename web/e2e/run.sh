#!/usr/bin/env sh
# Browser end-to-end test of the REAL UI code against an in-memory FAKE of supabase-js.
# Verifies UI logic and request payloads. It does NOT test SQL, RLS or a real Supabase.
# Needs: react, react-dom, esbuild, playwright (+ its chromium). Run from web/:  npm run test:e2e
set -e
HERE=$(cd "$(dirname "$0")" && pwd); WEB=$(dirname "$HERE")
export E2E_DIR=${E2E_DIR:-$(mktemp -d)}
if [ -x "$WEB/node_modules/.bin/esbuild" ]; then ESBUILD=${ESBUILD:-$WEB/node_modules/.bin/esbuild}; else ESBUILD=${ESBUILD:-npx --no-install esbuild}; fi  # absolute path: esbuild runs from a temp dir
SEARCH="['$WEB','$(npm root -g 2>/dev/null)']"
mkdir -p "$E2E_DIR/node_modules/@supabase/supabase-js"
rm -rf "$E2E_DIR/src"; cp -r "$WEB/src" "$E2E_DIR/src"
cp "$HERE/fake-supabase.js" "$E2E_DIR/node_modules/@supabase/supabase-js/index.js"
echo '{"name":"@supabase/supabase-js","main":"index.js"}' > "$E2E_DIR/node_modules/@supabase/supabase-js/package.json"
# The neon branch imports the Neon adapter instead: stub it with the same fake so the browser tests run on both variants.
mkdir -p "$E2E_DIR/node_modules/@neon/neon-js/supabase"
cp "$HERE/fake-supabase.js" "$E2E_DIR/node_modules/@neon/neon-js/supabase/index.js"
echo '{"name":"neon-js-supabase-fake","main":"index.js"}' > "$E2E_DIR/node_modules/@neon/neon-js/supabase/package.json"
for m in react react-dom; do
  ln -sfn "$(node -p "require('path').dirname(require.resolve('$m/package.json',{paths:$SEARCH}))")" "$E2E_DIR/node_modules/$m"
done
cp "$WEB/public/sw.js" "$E2E_DIR/sw.js"
cat > "$E2E_DIR/entry.tsx" <<'EOT'
import { createRoot } from 'react-dom/client';
import App from './src/App.tsx';
import { registerServiceWorker } from './src/lib/sw.ts';
createRoot(document.getElementById('root')!).render(<App />);
registerServiceWorker(true);
EOT
(cd "$E2E_DIR" && $ESBUILD entry.tsx --bundle --outfile=bundle.js --jsx=automatic --format=iife --loader:.css=empty \
  --define:import.meta.env.VITE_SUPABASE_URL='"http://fake"' --define:import.meta.env.VITE_SUPABASE_ANON_KEY='"fake"' --define:import.meta.env.VITE_NEON_URL='"http://fake"' --log-level=error)
node -e "const fs=require('fs');const d=process.env.E2E_DIR;fs.writeFileSync(d+'/index.html','<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><style>'+fs.readFileSync(d+'/src/styles.css','utf8')+'</style></head><body><div id=\"root\"></div><script src=\"bundle.js\"></script></body></html>')"
export PLAYWRIGHT_DIR=${PLAYWRIGHT_DIR:-$(node -p "require('path').dirname(require.resolve('playwright/package.json',{paths:$SEARCH}))")}
for s in ${SUITES:-e2e offline quota admin upgrade reports reports2 customers stockadjust purchase return insights}; do node "$HERE/$s.cjs" || exit 1; done
