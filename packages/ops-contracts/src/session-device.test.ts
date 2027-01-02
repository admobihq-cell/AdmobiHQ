import { expect, it } from "vitest"

import { sessionDevice } from "./session-device"

it.each([
  [{ browserName: "OkHttp", isMobile: true }, "Admobi app · Android"],
  [{ browserName: "CFNetwork", isMobile: true }, "Admobi app · iPhone"],
  [{ browserName: "Chrome", isMobile: false }, "Chrome · Desktop"],
  [{ browserName: "Safari", isMobile: true }, "Safari · Mobile"],
  [{ isMobile: true }, "Mobile app"],
  [{ deviceType: "Macintosh" }, "Macintosh"],
  [undefined, "Unknown device"],
])("%j reads as %s", (activity, label) => expect(sessionDevice(activity)).toBe(label))
