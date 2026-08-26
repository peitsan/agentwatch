// Send a test notification through the AgentWatch MCP server — the same
// code path opencode / Claude / Codex take when the LLM calls the
// agentwatch_notify tool. Verifies MCP -> relay -> phone.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const transport = new StdioClientTransport({
  command: 'node',
  args: ['G:/remoteapproval/packages/mcp/dist/index.js'],
})

const client = new Client({ name: 'agentwatch-test', version: '1.0' })
await client.connect(transport)

console.log('=== Connected to agentwatch MCP ===')
const status = await client.callTool({ name: 'agentwatch_pair_status', arguments: {} })
for (const c of status.content) if (c.type === 'text') console.log(c.text)

console.log('\n=== Sending agentwatch_notify "test" ===')
const res = await client.callTool({
  name: 'agentwatch_notify',
  arguments: {
    title: 'AgentWatch MCP test',
    body: 'Hello from MCP. opencode -> agentwatch -> relay -> your phone. ✓',
  },
})
for (const c of res.content) if (c.type === 'text') console.log(c.text)

await client.close()
console.log('\nDONE — check your phone notification.')
process.exit(0)
