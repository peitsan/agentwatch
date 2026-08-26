// Generate a 1024x1024 source PNG that `cargo tauri icon` will turn into the
// full icon set Tauri requires (ico, icns, png@1x/2x/3x, Square150x150Logo, etc.)
//
// Mark: dark square background + a centred filled dot, simulating the
// AgentWatch "watch dot" eye.

const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const OUT = path.join(__dirname, '..', 'src-tauri', 'icons')
fs.mkdirSync(OUT, { recursive: true })

const SIZE = 1024
const w = SIZE, h = SIZE
const raw = Buffer.alloc(w * h * 4)
const cx = (w - 1) / 2, cy = (h - 1) / 2
const outerR = SIZE * 0.46
const innerR = SIZE * 0.18
for (let y = 0; y < h; y += 1) {
  for (let x = 0; x < w; x += 1) {
    const i = (y * w + x) * 4
    const dx = x - cx, dy = y - cy
    const d = Math.sqrt(dx * dx + dy * dy)
    let r = 0x0b, g = 0x0d, b = 0x10
    if (d < innerR) { r = 0x2d; g = 0x6c; b = 0xdf } // inner dot
    else if (d < outerR) { r = 0x1d; g = 0x22; b = 0x29 } // ring
    raw[i + 0] = r
    raw[i + 1] = g
    raw[i + 2] = b
    raw[i + 3] = 0xff
  }
}

function crc32(buf) {
  const t = []
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) crc = (crc >>> 8) ^ t[(crc ^ buf[i]) & 0xff]
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0)
  const tt = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tt, data])), 0)
  return Buffer.concat([len, tt, data, crc])
}

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n, 0); return b }

function encodePng(width, height, rgba) {
  const scanlines = Buffer.alloc(height * (width * 4 + 1))
  for (let y = 0; y < height; y += 1) {
    scanlines[y * (width * 4 + 1)] = 0
    rgba.copy(scanlines, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  }
  const idat = zlib.deflateSync(scanlines, { level: 9 })
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Buffer.concat([u32(width), u32(height), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const big = encodePng(w, h, raw)
const target = path.join(OUT, 'app-icon.png')
fs.writeFileSync(target, big)
console.log('wrote', target, big.length, 'bytes')
