import { mergeConfig } from "vitest/config"

import shared from "@workspace/vitest-config/node"

export default mergeConfig(shared, {
  // Block tests render TSX; same automatic-runtime setup as apps/api.
  oxc: {
    jsx: {
      runtime: "automatic",
      importSource: "react",
    },
  },
  test: {
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
})
