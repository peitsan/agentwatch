# `claude-code-adapter-template`

> **Status:** planned for v0.2 β. This directory is reserved.

This will be the canonical example adapter for the **Claude Code** agent,
provided both as a working reference and as a copy-pasteable starting point
for adapter authors.

## What it will contain (v0.2 β)

```
claude-code-adapter-template/
├── README.md
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts          # exports the AgentAdapter
│   ├── controller.ts     # watches Claude Code's session log
│   ├── parser.ts         # normalizes Claude Code transcript events
│   ├── permissions.ts    # intercepts permission hooks
│   └── risk.ts           # agent-specific risk rules
└── test/
    └── *.test.ts
```

## How it will look at the call site

```ts
import { claudeCodeAdapter } from './src/index.js';
import { createDaemon } from '@agentwatch/daemon';

const daemon = createDaemon({
  adapters: [claudeCodeAdapter],
});

await daemon.start();
```

## When will this land?

The template requires `@agentwatch/adapter-sdk` to be stable (currently v0.1
α) and Claude Code's permission hook protocol to be documented externally
by Anthropic. Both prerequisites are tracked in the v0.2 β milestone.

## Building your own adapter in the meantime

The SDK exposes a minimal `AgentAdapter` interface — see
[`packages/adapter-sdk/src/index.ts`](../../packages/adapter-sdk/src/index.ts)
for the full type definitions and
[`packages/adapter-sdk/README.md`](../../packages/adapter-sdk/README.md) for
a worked example.

Until this template lands, the `daemon` package's built-in `claude-code`
adapter (in `packages/daemon/src/agents/claude-code/`) is the best working
reference.
