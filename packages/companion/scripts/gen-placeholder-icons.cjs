// Tiny build helper: emits placeholder PNG/ICO icons so `tauri build` doesn't
// complain about missing assets. Run with: `node scripts/gen-placeholder-icons.cjs`.
//
// Replace these with real branded icons before publishing.

const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const OUT = path.join(__dirname, '..', 'src-tauri', 'icons')
fs.mkdirSync(OUT, { recursive: true })

/** Generate a 32x32 RGBA PNG with a simple AgentWatch mark (filled circle). */
function makePng(size) {
  const w = size, h = size
  const raw = Buffer.alloc(w * h * 4)
  const cx = (w - 1) / 2, cy = (h - 1) / 2
  const r = Math.min(w, h) * 0.4
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4
      const dx = x - cx, dy = y - cy
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d < r) {
        // interior dot
        raw[i + 0] = 0x2d
        raw[i + 1] = 0x6c
        raw[i + 2] = 0xdf
        raw[i + 3] = 0xff
      } else {
        // dark background
        raw[i + 0] = 0x0b
        raw[i + 1] = 0x0d
        raw[i + 2] = 0x10
        raw[i + 3] = 0xff
      }
    }
  }
  return encodePng(w, h, raw)
}

function crc32(buf) {
  let c
  const table = []
  for (let n = 0; n < 256; n += 1) {
    c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff]
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0)
  const t = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0)
  return Buffer.concat([len, t, data, crc])
}

function encodePng(w, h, raw) {
  // PNG filter byte 0 per scanline
  const scanlines = Buffer.alloc(h * (w * 4 + 1))
  for (let y = 0; y < h; y += 1) {
    scanlines[y * (w * 4 + 1)] = 0
    raw.copy(scanlines, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const idat = zlib.deflateSync(scanlines)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.concat([u32(w), u32(h), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function u32(n) {
  const b = Buffer.alloc(4); b.writeUInt32BE(n, 0); return b
}

const sizes = [
  ['32x32.png', 32],
  ['128x128.png', 128],
  ['128x128@2x.png', 256],
  ['icon.png', 512],
]
for (const [name, sz] of sizes) {
  fs.writeFileSync(path.join(OUT, name), makePng(sz))
}

// Minimal .ico (single 32x32 image, BMP-format payload).
// We embed a BMP DIB inside the ICO so Windows accepts it.
const ico32 = makePng(32)
// Simplest valid .ico: use the PNG bytes as a single-image payload.
const icoHeader = Buffer.alloc(6)
icoHeader.writeUInt16LE(0, 0) // reserved
icoHeader.writeUInt16LE(1, 2) // type = icon
icoHeader.writeUInt16LE(1, 4) // count = 1
const icoEntry = Buffer.alloc(16)
icoEntry.writeUInt8(32, 0) // width (0 = 256)
icoEntry.writeUInt8(32, 1) // height
icoEntry.writeUInt8(0, 2)  // colors
icoEntry.writeUInt8(0, 3)  // reserved
icoEntry.writeUInt16LE(1, 4) // planes
icoEntry.writeUInt16LE(32, 6) // bpp
icoEntry.writeUInt32LE(ico32.length, 8)
icoEntry.writeUInt32LE(22, 12) // offset = 6 (header) + 16 (entry)
fs.writeFileSync(path.join(OUT, 'icon.ico'), Buffer.concat([icoHeader, icoEntry, ico32]))

// .icns for macOS: a minimal file containing a single 'ic07' (PNG, 128x128) entry.
const icns128 = makePng(128)
const icnsEntryType = Buffer.from('ic07', 'ascii')
const icnsEntryLen = Buffer.alloc(4); icnsEntryLen.writeUInt32BE(8 + icns128.length, 0)
const icnsEntry = Buffer.concat([icnsEntryType, icnsEntryLen, icns128])
const icnsHeader = Buffer.from('icns', 'ascii')
const icnsHeaderLen = Buffer.alloc(4); icnsHeaderLen.writeUInt32BE(8 + icnsEntry.length, 0)
fs.writeFileSync(path.join(OUT, 'icon.icns'), Buffer.concat([icnsHeader, icnsHeaderLen, icnsEntry]))

console.log('placeholder icons written to', OUT)
