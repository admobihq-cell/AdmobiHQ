export type PictureInfo = { contentType: "image/jpeg" | "image/png" | "image/webp"; extension: "jpg" | "png" | "webp"; width: number; height: number }

const u16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!
const u24le = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)
const text = (b: Uint8Array, at: number, length: number) => String.fromCharCode(...b.subarray(at, at + length))

function png(b: Uint8Array) {
  if (b.length < 33 || u16(b, 0) !== 0x8950 || text(b, 1, 3) !== "PNG" || text(b, 12, 4) !== "IHDR") return null
  const size = new DataView(b.buffer, b.byteOffset)
  return { width: size.getUint32(16), height: size.getUint32(20) }
}

function webp(b: Uint8Array) {
  if (b.length < 30 || text(b, 0, 4) !== "RIFF" || text(b, 8, 4) !== "WEBP") return null
  switch (text(b, 12, 4)) {
    case "VP8X":
      return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 }
    case "VP8L": {
      if (b[20] !== 0x2f) return null
      const bits = u24le(b, 21) | (b[24]! << 24)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
    case "VP8 ":
      if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null
      return { width: u24le(b, 26) & 0x3fff, height: u24le(b, 28) & 0x3fff }
    default:
      return null
  }
}

function jpeg(b: Uint8Array) {
  if (b.length < 4 || u16(b, 0) !== 0xffd8) return null
  let at = 2
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null
    const marker = b[at + 1]!
    if (marker === 0xff) {
      at += 1
      continue
    }
    // The frame header holds the size. C4, C8 and CC are in the same range and aren't frames.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: u16(b, at + 7), height: u16(b, at + 5) }
    const length = u16(b, at + 2)
    if (length < 2) return null
    at += 2 + length
  }
  return null
}

/** What a file really is, read from its own header, never from the name or type the client sent. Null when it isn't a JPEG, PNG or WebP picture. */
export function readPicture(bytes: Uint8Array): PictureInfo | null {
  const found = [
    { size: jpeg(bytes), contentType: "image/jpeg", extension: "jpg" } as const,
    { size: png(bytes), contentType: "image/png", extension: "png" } as const,
    { size: webp(bytes), contentType: "image/webp", extension: "webp" } as const,
  ].find((f) => f.size && f.size.width > 0 && f.size.height > 0)
  return found ? { contentType: found.contentType, extension: found.extension, ...found.size! } : null
}
