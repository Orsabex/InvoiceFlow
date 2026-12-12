#!/usr/bin/env bash
set -e
cd "$(dirname "$0")/../web"
cp src/lib/supabase.neon.ts src/lib/supabase.ts
npm install @neon/neon-js
echo "Now set VITE_NEON_URL in web/.env, then: npm run dev -- --host"
