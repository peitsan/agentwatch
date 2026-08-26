# Daemon unit tests

```
test/
├── README.md           ← you are here
└── unit/
    ├── crypto-engine.test.ts
    ├── pairing.test.ts
    ├── policy-engine.test.ts
    ├── audit-writer.test.ts
    └── session-manager.test.ts
```

## Status: v0.1 α scaffold

Every test file has 3–5 `it(...)` cases that actually run, plus a handful
of `it.todo(...)` cases that document the v0.2 β work. The pass set is
deliberately small in α — we want CI to prove the scaffold compiles, the
type contracts hold, and the simplest happy paths (file I/O, state
transitions, persistence round-trips) work. Real coverage of the
crypto / policy / audit logic lands in β once the third-party crypto
audit (RFC 001 §10.3) is complete.

## Running

```bash
pnpm --filter @agentwatch/daemon test
# or from this package directory:
pnpm test
```

Vitest is configured by the package's own dependencies; no root
`vitest.config.ts` is required. Tests resolve source via the package's
`tsconfig.json` (NodeNext) so `.js` extensions in imports are required.

## Conventions

- One test file per module under `src/`. File name mirrors the module.
- Every `it(...)` case must have a name that survives `-t "<name>"`
  filtering — prefer full sentences over abbreviations.
- v0.2 β: replace `it.todo(...)` lines with real assertions; do **not**
  delete them silently.
