#!/usr/bin/env bash
# Deploys a prod-config copy of admobi-api (no domain, so api.admobihq.com is untouched) for load tests.
# Overrides: Neon `loadtest` branch, test Upstash, dev Clerk, dummy Paystack/Resend keys.
# Usage: LOADTEST_DB=<loadtest branch pooled URL> LT_REDIS_URL=... LT_REDIS_TOKEN=... bash scripts/loadtest/deploy-copy.sh
# Never "Promote" the resulting deployment in the Vercel dashboard: it would replace real prod.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ENVF="$ROOT/apps/api/.env.local" # dev env (npm run env:pull -w api): source of the dev Clerk keys
: "${LOADTEST_DB:?set LOADTEST_DB to the loadtest branch URL}"
: "${LT_REDIS_URL:?set LT_REDIS_URL to the TEST Upstash db, never prod}"
: "${LT_REDIS_TOKEN:?set LT_REDIS_TOKEN}"
case "$LOADTEST_DB" in *ep-winter-rain*) echo "refusing: that is the prod database"; exit 1;; esac

val() { grep -E "^$1=" "$ENVF" | head -1 | cut -d= -f2- | sed -E "s/^'(.*)'$/\1/; s/^\"(.*)\"$/\1/"; }
args=(-b DATABASE_URL="$LOADTEST_DB" -e DATABASE_URL="$LOADTEST_DB"
  -e UPSTASH_REDIS_REST_URL="$LT_REDIS_URL" -e UPSTASH_REDIS_REST_TOKEN="$LT_REDIS_TOKEN"
  -e resend_api_key=re_loadtest_disabled -e PAYSTACK_SECRET_KEY=sk_test_loadtest_disabled -e LOADTEST=1)
for k in CLERK_SECRET_KEY CUSTOMER_CLERK_SECRET_KEY DRIVER_CLERK_SECRET_KEY CLERK_ORG_ID CLERK_ENCRYPTION_KEY \
         NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY NEXT_PUBLIC_CUSTOMER_CLERK_PUBLISHABLE_KEY NEXT_PUBLIC_DRIVER_CLERK_PUBLISHABLE_KEY; do
  v="$(val $k)"; [ -n "$v" ] || { echo "missing $k in $ENVF"; exit 1; }
  case "$k:$v" in *SECRET_KEY:sk_live_*) echo "refusing: $k is a prod Clerk key"; exit 1;; esac
  args+=(-e "$k=$v"); [[ $k == NEXT_PUBLIC_* ]] && args+=(-b "$k=$v")
done

# Deploy from a clean clone of HEAD: committed files only, as one archive
# (Hobby caps CLI uploads at 5000 files/day).
SRC="$(mktemp -d)"
trap 'rm -rf "$SRC"' EXIT
git clone -q --depth 1 "file://$ROOT" "$SRC/repo"
mkdir -p "$SRC/repo/.vercel" && cp "$ROOT/.vercel/repo.json" "$SRC/repo/.vercel/"
cd "$SRC/repo/apps/api"
vercel deploy --prod --skip-domain --yes --archive=tgz --meta loadtest=1 "${args[@]}"
