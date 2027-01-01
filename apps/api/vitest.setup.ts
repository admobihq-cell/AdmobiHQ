import { Socket, isIP } from "node:net"

/*
 * Tests may reach this machine, and nothing else. The test database is on it (lib/test-database-url.ts). Blank keys
 * (vitest.config.ts) stop most services; this also stops the ones that need no key, like Expo push.
 */
const allowed = new Set(["localhost", "127.0.0.1", "::1"])

const connect = Socket.prototype.connect
Socket.prototype.connect = function (this: Socket, ...args: unknown[]) {
  // net.connect passes its already sorted arguments as one array.
  const [first, second] = (Array.isArray(args[0]) ? args[0] : args) as [unknown, unknown]
  const options = (typeof first === "object" && first ? first : { host: typeof second === "string" ? second : undefined }) as { host?: string; path?: string }
  // No host means this machine. A path is a local pipe, unless it comes with a host.
  const host = options.host?.replace(/^\[|\]$/g, "")
  if (host && !allowed.has(host) && !(isIP(host) === 4 && host.startsWith("127."))) {
    const refused = new Error(`Tests may not connect to ${host}. Mock the call instead (apps/api/vitest.setup.ts).`)
    // Later, like a real refusal: the caller adds its error listener after this returns.
    setImmediate(() => this.destroy(refused))
    return this
  }
  return (connect as (...a: unknown[]) => Socket).apply(this, args)
} as typeof connect
