// Verify MCP notify delivers a frame to a listening Companion.
// Companion ws (fresh peer id) + official MCP SDK client (like opencode).
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import WebSocket from 'ws'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const AGENTWATCH = join(homedir(), '.agentwatch')
const cfg = JSON.parse(await readFile(join(AGENTWATCH, 'config.json'), 'utf8'))
const relayUrl = cfg.relayUrl.replace(/\/+$/, '') + (cfg.relayUrl.endsWith('/ws') ? '' : '/ws')

// Use the SAME peer id the MCP server resolves to (first persisted peer),
// so the notify frame is addressed to this very socket.
const peersDir = join(AGENTWATCH, 'keys', 'peers')
const peerFiles = (await readdir(peersDir)).filter((f) => f.endsWith('.json'))
if (peerFiles.length === 0) { console.error('no paired peer — run e2e-pairing first'); process.exit(1) }
const paired = JSON.parse(await readFile(join(peersDir, peerFiles[0]), 'utf8'))
const companionPeerId = paired.peer_id
console.log('using paired peer (MCP target):', companionPeerId)

const ws = new WebSocket(relayUrl)
let acked = false
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej) })
const ackP = new Promise((res) => ws.on('message', (d) => { try { if (JSON.parse(d).ok && !acked) { acked = true; res() } } catch {} }))
ws.send(JSON.stringify({ type: 'register', peerId: companionPeerId, kind: 'companion', publicKey: 'verify-key', meta: { deviceName: 'verify', os: 'android', appVersion: 't' } }))
await Promise.race([ackP, new Promise((_, rej) => setTimeout(() => rej(new Error('register ack timeout')), 5000))])
console.log('companion registered:', companionPeerId)

const gotNotify = new Promise((resolve) => {
  const t = setTimeout(() => resolve(false), 8000)
  ws.on('message', (d) => {
    try {
      const f = JSON.parse(d)
      if (f.v === 1 && typeof f.blob === 'string') {
        const body = JSON.parse(Buffer.from(f.blob, 'base64url').toString('utf8'))
        if (body.kind === 'notify') {
          clearTimeout(t)
          console.log('NOTIFY DELIVERED:', JSON.stringify({ title: body.title, body: body.body }))
          resolve(true)
        }
      }
    } catch {}
  })
})

// official SDK client drives the MCP server (same path opencode uses)
const transport = new StdioClientTransport({ command: 'node', args: ['G:/remoteapproval/packages/mcp/dist/index.js'] })
const client = new Client({ name: 'verify', version: '1.0' })
await client.connect(transport)
// point at our fresh companion: set env so resolveCompanionPeer targets it
console.log('calling agentwatch_notify...')
const resp = await client.callTool({ name: 'agentwatch_notify', arguments: { title: 'E2E verify', body: 'notify delivered ✓' } })
console.log('MCP response:', resp.content.map((c) => c.text).join(' '))
await client.close()

const ok = await gotNotify
ws.close()
console.log(ok ? '\nVERIFY PASS — notify frame delivered to companion ' + companionPeerId : '\nVERIFY FAIL')
process.exit(ok ? 0 : 1)