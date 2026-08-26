# `@agentwatch/adapter-sdk`

Public SDK for building **AgentWatch agent adapters**. An adapter bridges a specific Coding Agent (Claude Code, Aider, Cursor, Continue, …) into the AgentWatch daemon so its sessions, transcripts, and permission prompts can be monitored and approved remotely.

This package is pure TypeScript types + a tiny helper. It has no runtime dependencies and is safe to import from any Node 22+ project.

> Detailed protocol contract: see [`docs/product/agentwatch-rfc-001.md` §5.3](../../docs/product/agentwatch-rfc-001.md).

## Install

```bash
pnpm add @agentwatch/adapter-sdk
```

The SDK targets ES2023 / Node 22. It is published as ESM only.

## What's in the box

- `AgentAdapter` — the interface every adapter implements.
- `AgentController` — the long-lived handle the daemon drives.
- `DiscoveredSession`, `TranscriptEvent`, `PermissionRequest`, `Decision` — the normalized data shapes.
- `RiskTier` — the four-level risk classification (`safe` / `cautious` / `risky` / `critical`).
- `defaultRiskTier(cmd)` — a conservative v0.1 α fallback classifier.
- `ControllerOpts`, `ControllerEvent` — runtime knobs + outbound event union.

## How to implement your own adapter

```ts
import {
  type AgentAdapter,
  type AgentController,
  type ControllerEvent,
  type ControllerOpts,
  type Decision,
  type DiscoveredSession,
  type PermissionRequest,
  type TranscriptEvent,
  defaultRiskTier,
  SDK_VERSION,
} from '@agentwatch/adapter-sdk';

export const myAgent: AgentAdapter = {
  agent: 'my-agent',

  createController(opts: ControllerOpts): AgentController {
    const handlers = new Set<(e: ControllerEvent) => void>();
    const emit = (e: ControllerEvent) => handlers.forEach((h) => h(e));

    let stopped = false;

    // 1. Discover sessions (file watch, child process scan, IPC, etc.).
    // 2. Tail transcripts and emit `transcript` events.
    // 3. Intercept permission prompts and emit `permission_request`.
    // 4. On `applyDecision`, unblock the underlying agent.

    return {
      agent: 'my-agent',
      async start() { /* ... */ },
      async stop() { stopped = true; /* release resources */ },
      async applyDecision(d: Decision) { /* forward to agent */ },
      onEvent(h) { handlers.add(h); return () => handlers.delete(h); },
    };
  },

  classifyRisk(input, kind) {
    // Agent-specific rules here; fall back to the SDK default.
    return defaultRiskTier(input);
  },
};
```

Then register the adapter with the daemon (see `packages/daemon/src/agents/registry.ts`).

## Risk classification

`RiskTier` drives both UI affordances and default-decision behavior. The UI treats:

| Tier      | Biometric | Default on timeout |
| --------- | --------- | ------------------ |
| `safe`    | no        | `allow`            |
| `cautious`| no        | `reject`           |
| `risky`   | yes       | `reject`           |
| `critical`| yes + PIN | `reject`           |

Adapters SHOULD provide a `classifyRisk` implementation that knows the agent's native tool surface. `defaultRiskTier` is a last-resort shell-command heuristic and will misclassify anything agent-specific.

## Versioning

This package follows the AgentWatch project version (`0.1.x` during α). The wire format it describes is versioned independently via the daemon's `MessageEnvelope.protocolVersion` (RFC §6).

## License

Apache-2.0.
