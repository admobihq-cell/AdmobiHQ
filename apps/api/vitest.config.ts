import path from "node:path"
import { fileURLToPath } from "node:url"
import { mergeConfig } from "vitest/config"

import shared from "@workspace/vitest-config/node"

import { LIVE_SERVICE_KEYS } from "./lib/test-live-keys"

const dirname = path.dirname(fileURLToPath(import.meta.url))

export default mergeConfig(shared, {
  resolve: {
    alias: {
      "@": dirname,
    },
  },
  // This app's tsconfig sets "jsx": "preserve" (Next's own compiler does
  // the real transform in the app itself), which leaves Vite's Oxc
  // transformer with no signal to use React's automatic JSX runtime —
  // needed here because lib/pdf/*.test.tsx render JSX directly, the first
  // such tests in this project's Vitest config.
  oxc: {
    jsx: {
      runtime: "automatic",
      importSource: "react",
    },
  },
  test: {
    // No test may reach a real service: live keys are blank, and the setup file refuses other machines.
    env: Object.fromEntries(LIVE_SERVICE_KEYS.map((name) => [name, ""])),
    setupFiles: ["./vitest.setup.ts"],
    include: [
      "lib/**/*.{test,spec}.{ts,tsx}",
      "app/**/*.{test,spec}.{ts,tsx}",
      "scripts/**/*.{test,spec}.{ts,tsx}",
    ],
    // Several suites talk to the shared Neon instance, each with its own
    // Prisma pool. Run files one at a time — in parallel they exhaust the
    // connection limit and fail with pg-pool timeouts that look like test
    // failures but aren't.
    fileParallelism: false,
  },
})
