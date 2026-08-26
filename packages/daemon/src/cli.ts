#!/usr/bin/env node
// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §6, PRD §6.2
// `agentwatch` CLI entry point. Every command is a stub in v0.1 α that
// prints a "not yet implemented" banner and exits 0; the binary itself
// is real (version is read from package.json) so the install / upgrade
// path can be smoke-tested before the real implementations land in v0.2 β.
//
// Run: `pnpm dev` (tsx watch), or `node dist/cli.js` after `pnpm build`.

import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Command } from 'commander';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Resolve the daemon's own package.json. Works both when run from
 * `dist/cli.js` (production) and from `src/cli.ts` (tsx dev).
 */
function loadPackageVersion(): string {
  const candidates = [
    join(__dirname, '..', 'package.json'), // dist/cli.js → daemon/package.json
    join(__dirname, '..', '..', 'package.json'), // fallback: monorepo root
  ];
  for (const p of candidates) {
    try {
      const raw = readFileSync(p, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'name' in parsed &&
        (parsed as { name: string }).name === '@agentwatch/daemon' &&
        'version' in parsed
      ) {
        const v = (parsed as { version: unknown }).version;
        if (typeof v === 'string') return v;
      }
    } catch {
      // try next candidate
    }
  }
  return '0.0.0-unknown';
}

const VERSION = loadPackageVersion();

/** Banner printed for any not-yet-implemented command. */
function notImplemented(name: string): never {
  // Single line keeps log greppable; humans read the README.
  process.stdout.write(
    `agentwatch: command '${name}' is not yet implemented in v0.1 α. See docs/product/agentwatch-rfc-001.md.\n`,
  );
  process.exit(0);
}

/**
 * Best-effort LAN IPv4 address used as the default Relay host when the
 * user did not pass `--url`. Falls back to `127.0.0.1` when nothing
 * else is found (e.g. machine with only loopback up).
 */
function lanIp(): string {
  const nets = networkInterfaces();
  for (const addrs of Object.values(nets)) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) return a.address;
    }
  }
  return '127.0.0.1';
}

const program = new Command();

program
  .name('agentwatch')
  .description(
    'AgentWatch daemon CLI — discover Coding Agent sessions, route permission requests to a Companion client. v0.1 α scaffold.',
  )
  .version(VERSION, '--version', 'Print daemon version and exit')
  .helpOption('--help', 'Print command help')
  .showHelpAfterError(true);

// --- Lifecycle -------------------------------------------------------------

program
  .command('start')
  .description('Start the daemon (default: managed Relay; --lan for LAN-only; --relay-url for self-hosted).')
  .option('--lan', 'Start in LAN-only mode (Bonjour discovery, no Relay).')
  .option('--relay-url <url>', 'Use a self-hosted Relay (wss://...).', '')
  .option('--hook-port <n>', 'Fixed hook-server port (default 59777).', '59777')
  .option('--foreground', 'Run in the foreground (do not fork).', false)
  .action(async (opts: { lan?: boolean; relayUrl: string; hookPort?: string; foreground?: boolean }) => {
    const { startDaemon } = await import('./index.js');
    const hookPort = Number.parseInt(opts.hookPort ?? '59777', 10);
    await startDaemon({
      lan: opts.lan,
      relayUrl: opts.relayUrl || undefined,
      hookPort: Number.isFinite(hookPort) ? hookPort : 59777,
      foreground: opts.foreground,
    });
  });

program
  .command('stop')
  .description('Stop the running daemon.')
  .action(async () => {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const path = await import('node:path');
    const pidFile = path.join(os.homedir(), '.agentwatch', 'daemon.pid');
    try {
      const pidStr = await fs.readFile(pidFile, 'utf8');
      const pid = parseInt(pidStr, 10);
      if (Number.isFinite(pid)) {
        process.kill(pid, 'SIGTERM');
        console.log(`Sent SIGTERM to daemon PID ${pid}`);
      }
      await fs.unlink(pidFile).catch(() => undefined);
    } catch (err) {
      console.error(`Could not stop daemon: ${(err as Error).message}`);
    }
  });

program
  .command('restart')
  .description('Restart the daemon with the previously used options.')
  .action(() => notImplemented('restart'));

program
  .command('status')
  .description('Print daemon status as JSON (pid, uptime, components, sessions).')
  .option('--json', 'Output machine-readable JSON (default).', true)
  .action(() => notImplemented('status'));

// --- Pairing ---------------------------------------------------------------

program
  .command('mcp')
  .description('Print the MCP server command to wire into opencode / Claude Code / Codex.')
  .option('--url <relay>', 'Relay URL the MCP server should dial (default: LAN IP:8787).', '')
  .action(async (opts: { url?: string }) => {
    const relayUrl = opts.url || `ws://${lanIp()}:8787`;
    const configDir = join(homedir(), '.agentwatch');
    // Persist the relay URL so the MCP server picks it up from config.json.
    await mkdir(configDir, { recursive: true });
    try {
      const existing = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8')) as Record<string, unknown>;
      if (existing['relayUrl'] !== relayUrl) {
        const fs = await import('node:fs/promises');
        await fs.writeFile(
          join(configDir, 'config.json'),
          JSON.stringify({ ...existing, relayUrl }, null, 2),
          'utf8',
        );
      }
    } catch {
      const fs = await import('node:fs/promises');
      await fs.writeFile(
        join(configDir, 'config.json'),
        JSON.stringify({ relayUrl }, null, 2),
        'utf8',
      );
    }

    process.stdout.write('\n');
    process.stdout.write('  ═══════════════════════════════════════════════════\n');
    process.stdout.write('   AgentWatch — MCP server (opencode / Codex / Claude)\n');
    process.stdout.write('  ═══════════════════════════════════════════════════\n\n');
    process.stdout.write(`  Relay URL   : ${relayUrl}\n`);
    process.stdout.write(`  Config dir  : ${configDir}\n`);
    process.stdout.write('\n');
    process.stdout.write('  Wire the MCP server into your Coding Agent:\n\n');
    process.stdout.write('  opencode   →  opencode mcp add agentwatch -- node <repo>/packages/mcp/dist/index.js\n');
    process.stdout.write('  codex      →  codex mcp add agentwatch -- node <repo>/packages/mcp/dist/index.js\n');
    process.stdout.write('  claude     →  claude mcp add agentwatch -- node <repo>/packages/mcp/dist/index.js\n');
    process.stdout.write('\n');
    process.stdout.write('  The relay URL is read from ~/.agentwatch/config.json (written above).\n');
    process.stdout.write('  Start the relay first:  cd <repo>/relay && pnpm start\n');
    process.stdout.write('  Then start the daemon:  agentwatch start --relay-url <url>\n');
    process.stdout.write('  Pair a phone:           agentwatch pair\n');
    process.stdout.write('  ═══════════════════════════════════════════════════\n');
    process.stdout.write('\n');
    process.exit(0);
  });

program
  .command('pair')
  .description('Pair a new Companion client. Generates a QR + 6-digit SAS.')
  .option('--reset', 'Drop existing pairing and start fresh.', false)
  .option('--url <relay>', 'Override Relay URL for this pairing only.', '')
  .action(async (opts: { reset?: boolean; url?: string }) => {
    const { PairingManager } = await import('./crypto/pairing.js');
    const qrcodeMod = await import('qrcode-terminal');
    const qrcode = qrcodeMod.default ?? qrcodeMod;

    const configDir = join(homedir(), '.agentwatch');
    await mkdir(configDir, { recursive: true });

    const relayUrl = opts.url || `ws://${lanIp()}:8787`;
    const { loadOrCreatePeerId } = await import('./crypto/peer-id.js');
    const daemonPeerId = await loadOrCreatePeerId(configDir);
    const mgr = new PairingManager({ configDir, daemonPeerId });
    const p = mgr.initiate(relayUrl);

    process.stdout.write('\n');
    process.stdout.write('  ═══════════════════════════════════════════════════\n');
    process.stdout.write('   AgentWatch — Pair a Companion client (v0.2 β)\n');
    process.stdout.write('  ═══════════════════════════════════════════════════\n\n');

    process.stdout.write(`  Relay        : ${p.qrJson.relay}\n`);
    process.stdout.write(`  Daemon peer  : ${p.qrJson.daemon_peer_id}\n`);
    process.stdout.write(`  Pair ID      : ${p.pair_id}\n`);
    process.stdout.write(`  Valid until  : ${new Date(p.expires_at).toLocaleTimeString()}\n\n`);

    process.stdout.write('  Scan this QR with the AgentWatch Companion app:\n\n');
    const qrText = p.qrPayload;
    qrcode.generate(qrText, { small: true }, (qr: string) => process.stdout.write(qr + '\n'));
    process.stdout.write('\n');
    process.stdout.write('  Or open/paste on the Companion:  (copy the line below)\n');
    process.stdout.write('\n');
    process.stdout.write('  ┌────────────────────────────────────────────────┐\n');
    process.stdout.write(`  │ ${qrText.padEnd(46).slice(0, 46)} │\n`);
    process.stdout.write('  └────────────────────────────────────────────────┘\n');
    process.stdout.write('\n');

    process.stdout.write('  Verify SAS on the Companion screen matches:\n\n');
    process.stdout.write(`        ██████  ${p.sas}  ██████\n\n`);

    process.stdout.write('  After the Companion confirms, the pair completes.\n');
    process.stdout.write('  Run `agentwatch status` to check the relay link.\n');
    process.stdout.write('  ═══════════════════════════════════════════════════\n');
    process.stdout.write('\n');
    process.exit(0);
  });

program
  .command('unpair')
  .description('Remove all paired Companion clients.')
  .option('--peer <peerId>', 'Unpair a single peer by id.')
  .action(() => notImplemented('unpair'));

// --- Sessions & history ----------------------------------------------------

program
  .command('sessions')
  .description('List all currently known Coding Agent sessions.')
  .option('--all', 'Include terminated sessions.', false)
  .action(() => notImplemented('sessions'));

program
  .command('history <id>')
  .description('Export the approval/decision history for a session as JSONL.')
  .option('--out <file>', 'Write to file instead of stdout.', '')
  .action((_id: string, _opts: { out?: string }) => notImplemented('history'));

// --- Safety ----------------------------------------------------------------

program
  .command('panic')
  .description('EMERGENCY: terminate all Coding Agent processes within 3s.')
  .option('--reason <text>', 'Optional human-readable reason recorded in audit log.')
  .action(() => notImplemented('panic'));

program
  .command('policy')
  .description('View or edit the local risk policy (default: opens $EDITOR).')
  .option('--show', 'Print current policy as JSON.', false)
  .option('--set <json>', 'Replace policy from a JSON string.')
  .action(() => notImplemented('policy'));

// --- Observability ---------------------------------------------------------

program
  .command('logs')
  .description('Stream daemon logs (default: last 100 lines; -f to follow).')
  .option('-f, --follow', 'Follow log output (like tail -f).', false)
  .option('-n, --lines <n>', 'Number of lines to show initially.', '100')
  .action(() => notImplemented('logs'));

program
  .command('doctor')
  .description('Run diagnostics: network, dependencies, permissions, hook registration.')
  .action(() => notImplemented('doctor'));

// --- Hidden / meta ---------------------------------------------------------

program
  .command('version')
  .description('Print daemon version (alias for --version).')
  .action(() => {
    process.stdout.write(`${VERSION}\n`);
    process.exit(0);
  });

program
  .command('help')
  .description('Print this help text.')
  .action(() => {
    program.outputHelp();
    process.exit(0);
  });

// Default: if user types `agentwatch` with no subcommand, show help.
program.action(() => {
  program.outputHelp();
  process.exit(0);
});

program.parseAsync(process.argv).catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`agentwatch: fatal: ${msg}\n`);
  process.exit(1);
});
