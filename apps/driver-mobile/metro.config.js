const { getSentryExpoConfig } = require("@sentry/react-native/metro")
const { FileStore } = require("metro-cache")
const os = require("node:os")
const path = require("node:path")

const projectRoot = __dirname
const workspaceRoot = path.resolve(projectRoot, "../..")
const mobileModules = path.resolve(projectRoot, "node_modules")
const geoPackage = path.resolve(workspaceRoot, "packages/geo")
// The SOS screens are the first VALUE imports from ops-contracts in this app —
// every earlier one was `import type`, which is erased before Metro ever sees
// it — so the package now needs the same watch/resolve wiring as geo.
const opsContractsPackage = path.resolve(workspaceRoot, "packages/ops-contracts")
const mobileUiPackage = path.resolve(workspaceRoot, "packages/mobile-ui")
const sentryConfigPackage = path.resolve(workspaceRoot, "packages/sentry-config")

/** @type {import('expo/metro-config').MetroConfig} */
const config = getSentryExpoConfig(projectRoot)

// Metro's default cache dir (os.tmpdir()/metro-cache) is shared across every
// project on the machine. Give this app its own so concurrent builds of the
// other Expo apps don't race each other's cache-clear (EPERM).
config.cacheStores = [
  new FileStore({
    root: path.join(os.tmpdir(), "metro-cache-driver-mobile"),
  }),
]

// Only watch packages this app imports — not the whole monorepo (avoids
// ENOENT spam from sibling Next.js apps writing under apps/*/.next).
config.watchFolders = [geoPackage, opsContractsPackage, mobileUiPackage, sentryConfigPackage]
config.resolver.nodeModulesPaths = [
  mobileModules,
  path.resolve(workspaceRoot, "node_modules"),
]

const appsDir = path.resolve(workspaceRoot, "apps").replace(/\\/g, "/")
// Metro's Windows FallbackWatcher calls fs.watch() on every crawled dir.
// Ignore must match the `android` folder itself (not only children), or the
// walker descends into ephemeral Gradle/Kotlin caches and crashes with ENOENT
// when those paths disappear mid-watch.
const escapedAppsDir = appsDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
config.resolver.blockList = [
  new RegExp(`${escapedAppsDir}/[^/]+/\\.next(/|$)`),
  /expo-modules-autolinking\/android(\/|$)/,
  /\/android\/.*\/build(\/|$)/,
]

function resolveFromMobile(moduleName) {
  return require.resolve(moduleName, { paths: [mobileModules] })
}

config.resolver.extraNodeModules = {
  react: path.dirname(resolveFromMobile("react/package.json")),
  "react-dom": path.dirname(resolveFromMobile("react-dom/package.json")),
  "@workspace/geo": geoPackage,
  "@workspace/ops-contracts": opsContractsPackage,
  "@workspace/mobile-ui": mobileUiPackage,
  "@workspace/sentry-config": sentryConfigPackage,
}

const reactAliases = new Set([
  "react",
  "react-dom",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
])

const originalResolveRequest = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (reactAliases.has(moduleName) || moduleName.startsWith("react-dom/")) {
    return {
      filePath: resolveFromMobile(moduleName),
      type: "sourceFile",
    }
  }

  // Explicit entries for workspace packages (Expo web often fails on
  // exports-only resolution of raw-TS workspace sources).
  if (moduleName === "@workspace/geo") {
    return {
      filePath: path.join(geoPackage, "src/index.ts"),
      type: "sourceFile",
    }
  }

  if (moduleName === "@workspace/ops-contracts") {
    return {
      filePath: path.join(opsContractsPackage, "src/index.ts"),
      type: "sourceFile",
    }
  }

  if (moduleName === "@workspace/mobile-ui") {
    return {
      filePath: path.join(mobileUiPackage, "src/index.ts"),
      type: "sourceFile",
    }
  }

  if (originalResolveRequest) {
    return originalResolveRequest(context, moduleName, platform)
  }

  return context.resolveRequest(context, moduleName, platform)
}

module.exports = config
