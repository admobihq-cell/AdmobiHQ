# Marketing site on Netlify, and how to go back to Vercel

On 2026-12-22 Vercel disabled every deployment (`402 DEPLOYMENT_DISABLED`, usage limits / unpaid bill).
The marketing site (`apps/web`) was put on Netlify so it could stay online.
The API, ops, app and driver sites have no Netlify copy and stay down until Vercel is back.
Vercel limits are expected to reset on **2027-01-20**.

## DNS before the change (Vercel)

DNS is on Cloudflare. All records **DNS only** (grey cloud), TTL Auto.

| Type | Name | Content | Changed for Netlify? |
|---|---|---|---|
| A | `admobihq.com` (`@`) | `216.198.79.1` | Yes, deleted |
| A | `admobihq.com` (`@`) | `64.29.17.1` | Yes, deleted |
| A | `www` | `64.29.17.1` | Yes, deleted |
| A | `www` | `64.29.17.65` | Yes, deleted |
| A | `*` | `216.198.79.65` | **No, never delete** (covers subdomains with no record of their own) |
| A | `*` | `64.29.17.65` | **No, never delete** |

CAA, Clerk, MX and TXT records are not part of this change.

## DNS while on Netlify

| Type | Name | Target | Proxy |
|---|---|---|---|
| CNAME | `@` | `admobimedia.netlify.app` | DNS only |
| CNAME | `www` | `admobimedia.netlify.app` | DNS only |

## Going back to Vercel

Do not remove the domains or projects in Vercel in the meantime. DNS alone then decides which host serves the site.

1. Check https://ops.admobihq.com loads. If it still says "Payment required", stop: Vercel is not back yet (check Settings → Billing).
2. In Vercel, redeploy the website project (`admobi-hq-web`) from the latest `master`. Pushes made during the outage were refused. Redeploy `api`, `ops`, `app` and `driver` too if they are behind.
3. In Cloudflare, delete the two CNAMEs above (`@` and `www`).
4. Add back the four A records marked "Yes, deleted", all DNS only.
5. After about 10 minutes, open https://admobihq.com and https://www.admobihq.com. If there is a certificate warning, wait, then check Vercel → project → Settings → Domains. If Vercel shows different DNS values there, use those.
6. Submit a test lead form.

Content is not lost either way: both hosts use the same production database and media storage.
Staying on Netlify also works. The forms only need the API back on Vercel.

## Netlify setup

- Site `admobimedia` (https://admobimedia.netlify.app), deploys from `master`, config in [`apps/web/netlify.toml`](../../apps/web/netlify.toml).
- It must build from the repo root. With `base = "apps/web"`, npm skips the root devDependencies but still runs the root `postinstall` (`patch-package`), and the install fails.
- Variables are copied from Infisical `prod`, production context only, so deploy previews have none.
- Clarity and the default Google Analytics ID are off, because they need `VERCEL_ENV=production`.
