import * as Sentry from "@sentry/react-native"
import { scrubOptions } from "@workspace/sentry-config/scrub"
import * as Updates from "expo-updates"

/** Admobi HQ Sentry project (admobi-media / admobi-hq), shared with the web apps. DSN is public by design. */
const SENTRY_DSN =
  "https://31b3bd4f4e11809c71541c8dcb24a3f4@o4511701700182016.ingest.de.sentry.io/4511701707194448"

function resolveEnvironment(): string {
  return Updates.channel || (__DEV__ ? "development" : "production")
}

// Not `beforeSendSpan`: the SDK hands it to the native side, where it doesn't belong and could crash the app. The spans
// in a transaction are cleaned by `beforeSendTransaction`.
const { beforeSend, beforeSendTransaction, beforeBreadcrumb } = scrubOptions

export function initSentry() {
  Sentry.init({
    beforeSend,
    beforeSendTransaction,
    beforeBreadcrumb,
    dsn: __DEV__ ? undefined : (process.env.EXPO_PUBLIC_SENTRY_DSN ?? SENTRY_DSN),
    enabled: !__DEV__,
    environment: resolveEnvironment(),
    tracesSampleRate: 0.05,
    initialScope: {
      tags: { app: "customer-mobile" },
    },
  })
}
