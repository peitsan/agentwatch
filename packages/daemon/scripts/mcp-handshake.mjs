// MCP stdio handshake smoke test using the OFFICIAL MCP SDK Client,
// exactly the code path opencode / Claude / Codex spawn.
// Verifies initialize + tools/list handshake against packages/mcp/dist/index.js.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const transport = new StdioClientTransport({
  command: 'node',
  args: ['G:/remoteapproval/packages/mcp/dist/index.js'],
})

const client = new Client({ name: 'agentwatch-smoke', version: '1.0' })
await client.connect(transport)

const tools = await client.listTools()
console.log('=== MCP tools/list OK ===')
for (const t of tools.tools) {
  console.log('  -', t.name, ':', (t.description || '').slice(0, 60))
}
console.log(`\nTotal tools: ${tools.tools.length}`)

// Try pair_status (does not require relay, just reports status)
try {
  const res = await client.callTool({ name: 'agentwatch_pair_status', arguments: {} })
  console.log('\n=== pair_status ===')
  for (const c of res.content) if (c.type === 'text') console.log(c.text)
} catch (e) {
  console.log('\npair_status error:', e instanceof Error ? e.message : String(e))
}

await client.close()
console.log('\nDONE — MCP handshake succeeded')
process.exit(0)
