const appJson = require("./app.json")

/** Google's client IDs: public, and set per EAS environment. Without them sign-in uses the browser. */
const GOOGLE_KEYS = [
  "EXPO_PUBLIC_CLERK_GOOGLE_WEB_CLIENT_ID",
  "EXPO_PUBLIC_CLERK_GOOGLE_ANDROID_CLIENT_ID",
  "EXPO_PUBLIC_CLERK_GOOGLE_IOS_CLIENT_ID",
  "EXPO_PUBLIC_CLERK_GOOGLE_IOS_URL_SCHEME",
]

/** app.json stays the source of truth; this only adds what comes from the environment. */
module.exports = () => ({
  expo: {
    ...appJson.expo,
    extra: {
      ...appJson.expo.extra,
      ...Object.fromEntries(GOOGLE_KEYS.map((key) => [key, process.env[key]])),
    },
  },
})
