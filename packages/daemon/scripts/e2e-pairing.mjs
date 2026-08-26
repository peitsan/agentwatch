// E2E: Companion <-> daemon pairing (pair_confirm) + MCP notify delivery.
//
// Simulates a Companion phone exactly like the Tauri APK:
//   1. GET daemon /pair-qr (what the web page shows) → decode qrPayload
//   2. generate a fresh Ed25519 key (noble, same as Web Crypto Ed25519)
//   3. open a relay ws as a companion peer
//   4. send pair_confirm (canonical-JSON signed) to the daemon peer id
//   5. wait for daemon /pair-status to report paired=true
//   6. call the MCP agentwatch_notify tool and assert this socket receives it
//
// Run:  node packages/daemon/e2e-pairing.mjs <daemonPort>
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import WebSocket from 'ws'

const DAEMON_PORT = process.argv[2] || '59781'
const DAEMON = `http://127.0.0.1:${DAEMON_PORT}`
const { ed25519 } = await import('@noble/curves/ed25519')

const b64url = (b) => Buffer.from(b).toString('base64url')
const b64urlDecode = (s) => Buffer.from(s, 'base64url')
const canonicalJson = (v) => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return '[' + v.map(canonicalJson).join(',') + ']'
  const entries = Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return '{' + entries.map(([k, x]) => JSON.stringify(k) + ':' + canonicalJson(x)).join(',') + '}'
}

// 1) fetch pair QR + SAS from the daemon
const qr = await (await fetch(`${DAEMON}/pair-qr`)).json()
console.log('daemon /pair-qr:', { sas: qr.sas, relay: qr.relay, daemon_peer_id: qr.daemon_peer_id })
const payload = JSON.parse(b64urlDecode(qr.qrPayload.split('p=')[1]).toString('utf8'))
console.log('decoded qr:', payload)

// 2) companion identity
const seed = randomBytes(32)
const pubKey = ed25519.getPublicKey(seed)
const companionPeerId = 'companion-e2e-' + randomBytes(4).toString('hex')

// 3) open relay ws
const url = qr.relay.replace(/\/+$/, '') + (qr.relay.endsWith('/ws') ? '' : '/ws')
console.log('connecting relay:', url)
const ws = new WebSocket(url)
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej) })
const ack = new Promise((res) => ws.on('message', (d) => { try { if (JSON.parse(d).ok) res() } catch {} }))
ws.send(JSON.stringify({ type: 'register', peerId: companionPeerId, kind: 'companion', publicKey: b64url(seed), meta: { deviceName: 'e2e', os: 'android', appVersion: 'test' } }))
await ack
console.log('registered as companion:', companionPeerId)

const received = []
ws.on('message', (d) => {
  try {
    const f = JSON.parse(d)
    if (f.v === 1 && typeof f.blob === 'string') {
      const body = JSON.parse(b64urlDecode(f.blob).toString('utf8'))
      received.push(body)
      console.log('[companion] received frame kind=', body.kind, body.kind === 'notify' ? JSON.stringify({title: body.title, body: body.body}) : '')
    }
  } catch {}
})

// 4) send pair_confirm
const companionEcdhPub = 'e2e-ecdh-' + b64url(randomBytes(16))
const msg = canonicalJson({
  pair_id: payload.pair_id,
  companion_peer_id: companionPeerId,
  companion_ecdh_pub: companionEcdhPub,
  companion_ed25519_pub: b64url(pubKey),
  nonce: payload.nonce,
})
const sig = ed25519.sign(Buffer.from(msg, 'utf8'), seed)
ws.send(JSON.stringify({
  v: 1, from: companionPeerId, to: payload.daemon_peer_id, ts: Date.now(),
  blob: b64url(JSON.stringify({
    kind: 'pair_confirm',
    pair_id: payload.pair_id,
    companion_peer_id: companionPeerId,
    companion_ecdh_pub: companionEcdhPub,
    companion_ed25519_pub: b64url(pubKey),
    nonce: payload.nonce,
    sas: qr.sas,
    sig: b64url(sig),
  })),
}))
console.log('sent pair_confirm with SAS', qr.sas)

// 5) wait for daemon to persist
for (let i = 0; i < 15; i++) {
  await new Promise((r) => setTimeout(r, 500))
  const st = await (await fetch(`${DAEMON}/pair-status`)).json()
  if (st.paired) {
    console.log('PAIRING OK — daemon reports paired peer_id=', st.peer_id)
    break
  }
  if (i === 14) { console.error('FAIL: daemon never reported paired'); process.exit(1) }
}
const st = await (await fetch(`${DAEMON}/pair-status`)).json()
console.log('final /pair-status:', st)

// 6) trigger MCP notify and confirm delivery
const mcp = spawn('node', ['G:/remoteapproval/packages/mcp/dist/index.js'], { stdio: ['pipe','pipe','pipe'] })
let mcpBuf = Buffer.alloc(0)
const mcpPending = new Map()
let mcpId = 1
mcp.stdout.on('data', (d) => {
  mcpBuf = Buffer.concat([mcpBuf, d])
  while (true) {
    const idx = mcpBuf.indexOf('\r\n\r\n')
    if (idx < 0) break
    const head = mcpBuf.slice(0, idx).toString('utf8')
    const m = /Content-Length: (\d+)/.exec(head)
    if (!m) { mcpBuf = mcpBuf.slice(idx+4); continue }
    const len = +m[1]; const start = idx+4
    if (mcpBuf.length < start+len) break
    const body = mcpBuf.slice(start, start+len).toString('utf8')
    mcpBuf = mcpBuf.slice(start+len)
    try { const j = JSON.parse(body); if (j.id && mcpPending.has(j.id)) { mcpPending.get(j.id)(j); mcpPending.delete(j.id) } } catch {}
  }
})
const mcpCall = (method, params={}) => new Promise((res) => {
  const id = mcpId++
  mcpPending.set(id, res)
  const body = JSON.stringify({ jsonrpc:'2.0', id, method, params })
  mcp.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
})
await new Promise((res) => setTimeout(res, 300)) // let MCP boot + connect
console.log('\n--- MCP notify test ---')
const notifyRes = await mcpCall('tools/call', { name: 'agentwatch_notify', arguments: { title: 'E2E pair', body: 'Binding OK — from MCP notify' } })
const text = notifyRes.result?.content?.map((c) => c.text).join('\n') ?? JSON.stringify(notifyRes)
console.log('notify result:', text)

await new Promise((r) => setTimeout(r, 800))
const gotNotify = received.some((b) => b.kind === 'notify')
console.log('\ncompanion received notify:', gotNotify)
mcp.kill()
ws.close()
console.log(gotNotify ? '\nE2E PASS — paired + notify delivered to phone' : '\nE2E FAIL — notify not received')
process.exit(gotNotify ? 0 : 1)
