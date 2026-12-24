import path from "node:path"
import { fileURLToPath } from "node:url"

import { withSentryConfig } from "@sentry/nextjs"

import { getSentryBuildPluginOptions } from "@workspace/sentry-config/build-options"

const appDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.join(appDir, "../..")

// Baseline hardening on every response. frame-ancestors / X-Frame-Options stop
// clickjacking (nothing legitimately frames this app); nosniff stops browsers second-guessing
// the Content-Type of proxied uploads. HSTS is left to Vercel, which already
// sends it. See docs/shared/SECURITY.md.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Monorepo: trace deps from repo root on Vercel (matches apps/web).
  outputFileTracingRoot: repoRoot,
  transpilePackages: [
    "@workspace/ui",
    "@workspace/sentry-config",
    "@workspace/ops-contracts",
    "@workspace/ops-queries",
    "@workspace/ops-api-client",
    "@workspace/geo",
    "@workspace/query-client",
  ],
  // Exports run in the browser. Bundling it for the server also pulls in an optional S3 module we do not install.
  serverExternalPackages: ["exceljs"],
  images: {
    minimumCacheTTL: 60 * 60 * 24 * 31,
  },
  // Monorepo: stop Turbopack from using C:\Users\victo\ as the workspace root
  turbopack: {
    root: repoRoot,
  },
  async redirects() {
    return [
      // Land straight on the first settings tab — no /settings render + hop.
      { source: "/settings", destination: "/settings/flags", permanent: false },
      // Home merged into Overview, the landing page; keeps old bookmarks working.
      { source: "/home", destination: "/overview", permanent: true },
    ]
  },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      {
        source: "/icon",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/apple-icon",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ]
  },
}

export default withSentryConfig(nextConfig, getSentryBuildPluginOptions())
