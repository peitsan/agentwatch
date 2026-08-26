// AgentWatch MCP server — v0.2 β
// stdio MCP server that exposes AgentWatch tools to Coding Agents
// (opencode, Claude Code, Codex). When an agent calls a tool, this server
// dials the relay WebSocket as a `daemon` peer and pushes an approval-
// request / notification frame to the paired Companion phone.
//
// Tools:
//   - agentwatch_request_approval — send an approval request + WAIT for
//     the phone's allow/deny, returning the decision (blocking).
//   - agentwatch_notify — fire-and-forget notification (no wait).
//   - agentwatch_pair_status — report relay link + paired peers.
//
// Transport: stdio. Run it as a subprocess of the Coding Agent:
//   opencode:  "opencode mcp add agentwatch -- node <path>/dist/index.js"
//   claude:    "claude mcp add agentwatch -- node <path>/dist/index.js"
//   codex:     "codex mcp add agentwatch -- node <path>/dist/index.js"

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

import { AgentWatchRelay, type ApprovalDecision } from './relay.js';
import { resolveConfig, type MpcConfig } from './config.js';

async function main(): Promise<void> {
  const config: MpcConfig = await resolveConfig();

  const relay = new AgentWatchRelay({
    url: config.relayUrl,
    peerId: config.daemonPeerId,
    companionPeerId: config.companionPeerId,
  });

  const server = new McpServer({
    name: 'agentwatch',
    version: '0.2.0-beta',
  });

  server.tool(
    'agentwatch_request_approval',
    'Send an approval request to the paired Companion phone and wait for '
      + 'the user to allow or deny. Use when a risky operation needs human '
      + 'confirmation before proceeding.',
    {
      tool: z.string().describe('The agent tool being requested (e.g. Bash, Write).'),
      args: z.record(z.unknown()).describe('Arguments the tool would be called with.'),
      preview: z.string().describe('Human-readable command / change preview shown on the phone.'),
      risk: z.enum(['low', 'medium', 'high', 'critical']).default('high')
        .describe('Risk tier shown on the phone.'),
      timeoutMs: z.number().int().positive().max(600_000).default(120_000)
        .describe('Max ms to wait for the phone decision (default 120s).'),
    },
    async ({ tool, args, preview, risk, timeoutMs }) => {
      const decision: ApprovalDecision = await relay.requestApproval({
        tool,
        args,
        preview,
        risk,
        timeoutMs,
      });
      if (decision.allowed) {
        return {
          content: [{ type: 'text', text: `APPROVED by user (${tool}). Proceed.` }],
        };
      }
      return {
        content: [{ type: 'text', text: `DENIED by user (${tool}). Do NOT proceed.` }],
      };
    },
  );

  server.tool(
    'agentwatch_notify',
    'Send a fire-and-forget notification to the paired Companion phone '
      + '(does not wait for a response). Use for progress / status updates.',
    {
      title: z.string().describe('Short notification title.'),
      body: z.string().describe('Notification body text.'),
    },
    async ({ title, body }) => {
      await relay.notify({ title, body });
      return { content: [{ type: 'text', text: 'Notification sent.' }] };
    },
  );

  server.tool(
    'agentwatch_pair_status',
    'Report whether the relay link is up and which Companion peers are paired.',
    {},
    async () => {
      const status = relay.status();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { relay: config.relayUrl, daemonPeerId: config.daemonPeerId, ...status },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  await relay.connect().catch((err) => {
    // Relay may not be up yet (agent started before `agentwatch start`).
    // Tools will report "relay not connected" and the client auto-reconnects
    // on the next call — do not hard-fail the MCP handshake.
    process.stderr.write(`[agentwatch-mcp] relay unreachable: ${(err as Error).message}\n`);
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(`[agentwatch-mcp] relay=${config.relayUrl} daemon=${config.daemonPeerId}\n`);
}

main().catch((err) => {
  process.stderr.write(`[agentwatch-mcp] fatal: ${(err as Error).message}\n`);
  process.exit(1);
});
