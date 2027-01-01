/**
 * Keys that reach a real service. vitest.config.ts blanks them, because lib/load-env reads the real
 * ones from .env.local and never replaces a name that is already set, even to an empty value.
 * A test that needs a key sets a fake one with vi.stubEnv. Add a new service's key here.
 */
export const LIVE_SERVICE_KEYS = [
  "resend_api_key",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "redis_upstash",
  "REDIS_URL",
  "PAYSTACK_SECRET_KEY",
  "PAYSTACK_PUBLIC_KEY",
  "CLERK_SECRET_KEY",
  "CUSTOMER_CLERK_SECRET_KEY",
  "DRIVER_CLERK_SECRET_KEY",
  "CLERK_ENCRYPTION_KEY",
  "BLOB_READ_WRITE_TOKEN",
  "CLOUDINARY_URL",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "SENTRY_DSN",
  "NEXT_PUBLIC_SENTRY_DSN",
  "SENTRY_AUTH_TOKEN",
  "TURNSTILE_SECRET_KEY",
  "API_KEY_PEXELS",
  "VERCEL_OIDC_TOKEN",
] as const
