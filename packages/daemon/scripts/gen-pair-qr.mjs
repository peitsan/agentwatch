// Generate a pairing QR PNG + print the SAS, exactly like `agentwatch pair`
// but writing the QR to an image file so the user can scan it from the
// phone (the webui Companion is the scan side).
//
// Usage: node scripts/gen-pair-qr.mjs [--url ws://ip:8787] [--out out.png]
//
// Emits:
//   - <out>.png            the QR image (default ./pair-qr.png)
//   - prints relay, daemon peer id, SAS, and the full pair URL to stdout.

import { mkdir, writeFile } from 'node:fs/promises'
import { homedir, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import QRCode from 'qrcode'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

function lanIp() {
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) return a.address
    }
  }
  return '127.0.0.1'
}

function args() {
  const out = { url: '', out: '' }
  for (let i = 2; i < process.argv.length; i += 1) {
    if (process.argv[i] === '--url') out.url = process.argv[i + 1] ?? ''
    if (process.argv[i] === '--out') out.out = process.argv[i + 1] ?? ''
  }
  return out
}

const { url, out } = args()
const configDir = join(homedir(), '.agentwatch')
await mkdir(configDir, { recursive: true })

const relayUrl = url || `ws://${lanIp()}:8787`

const { PairingManager } = await import('../dist/crypto/pairing.js')
const { loadOrCreatePeerId } = await import('../dist/crypto/peer-id.js')
const daemonPeerId = await loadOrCreatePeerId(configDir)
const mgr = new PairingManager({ configDir, daemonPeerId })
const p = mgr.initiate(relayUrl)

const outPath = out || join(__dirname, '..', 'pair-qr.png')
await QRCode.toFile(outPath, p.qrPayload, { width: 600, margin: 2, errorCorrectionLevel: 'M' })

console.log('Relay        : ' + p.qrJson.relay)
console.log('Daemon peer  : ' + p.qrJson.daemon_peer_id)
console.log('Pair ID      : ' + p.pair_id)
console.log('SAS          : ' + p.sas)
console.log('QR image     : ' + outPath)
console.log('Full URL     : ' + p.qrPayload)
console.log('')
console.log('手机打开 http://' + lanIp() + ':5174/  → 点 Start camera 扫上面的 QR → 输入 SAS: ' + p.sas)