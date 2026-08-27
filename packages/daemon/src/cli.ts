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
  .action(async () => {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const os = await import('node:os');
    const pidFile = path.join(os.homedir(), '.agentwatch', 'daemon.pid');
    try {
      const pidStr = await fs.readFile(pidFile, 'utf8');
      const pid = parseInt(pidStr, 10);
      if (Number.isFinite(pid)) {
        process.kill(pid, 'SIGTERM');
        // Wait for the process to exit, then re-spawn.
        for (let i = 0; i < 30; i++) {
          try {
            process.kill(pid, 0);
            await new Promise((r) => setTimeout(r, 200));
          } catch {
            break;
          }
        }
      }
    } catch {
      // no pid file — fresh start
    }
    const { spawn } = await import('node:child_process');
    const child = spawn(process.argv[0]!, [process.argv[1]!, 'start'], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    process.stdout.write(`agentwatch: restart launched (PID ${child.pid})\n`);
    process.exit(0);
  });

program
  .command('status')
  .description('Print daemon status as JSON (pid, uptime, components, sessions).')
  .option('--json', 'Output machine-readable JSON (default).', true)
  .action(async (opts: { json?: boolean }) => {
    const { readDaemonStatus, listSessions, readPeerList } = await import(
      './cli-commands.js'
    );
    const [status, sessions, peers] = await Promise.all([
      readDaemonStatus(),
      listSessions(),
      readPeerList(),
    ]);
    const payload = {
      ...status,
      sessions,
      peers,
    };
    if (opts.json !== false) {
      process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
    } else {
      process.stdout.write(formatStatus(payload) + '\n');
    }
  });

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
  .action(async (opts: { peer?: string }) => {
    const { unpairAll } = await import('./cli-commands.js');
    const r = await unpairAll(opts.peer);
    process.stdout.write(`agentwatch: removed ${r.removed} pairing(s)\n`);
    process.exit(0);
  });

// --- Sessions & history ----------------------------------------------------

program
  .command('sessions')
  .description('List all currently known Coding Agent sessions.')
  .option('--all', 'Include terminated sessions.', false)
  .action(async (_opts: { all?: boolean }) => {
    const { listSessions, readPeerList } = await import('./cli-commands.js');
    const [sessions, peers] = await Promise.all([listSessions(), readPeerList()]);
    if (sessions.length === 0) {
      process.stdout.write('agentwatch: no active sessions\n');
    } else {
      process.stdout.write(`agentwatch: ${sessions.length} session(s)\n`);
      for (const s of sessions) {
        process.stdout.write(
          `  - ${s.id}  [${s.adapter}]  ${s.label}\n`,
        );
      }
    }
    if (peers.length > 0) {
      process.stdout.write(`\nagentwatch: ${peers.length} paired device(s)\n`);
      for (const p of peers) {
        process.stdout.write(`  - ${p.peer_id}  (paired ${new Date(p.paired_at).toISOString()})\n`);
      }
    }
  });

program
  .command('history <id>')
  .description('Export the approval/decision history for a session as JSONL.')
  .option('--out <file>', 'Write to file instead of stdout.', '')
  .action(async (id: string, opts: { out?: string }) => {
    const path = await import('node:path');
    const os = await import('node:os');
    const fs = await import('node:fs/promises');
    const audit = path.join(os.homedir(), '.agentwatch', 'audit', 'current.jsonl');
    let raw: string;
    try {
      raw = await fs.readFile(audit, 'utf8');
    } catch {
      process.stderr.write('agentwatch: no audit log found\n');
      process.exit(1);
    }
    const lines = raw.split('\n').filter((l) => l.length > 0 && l.includes(`"session":"${id}"`));
    if (opts.out) {
      await fs.writeFile(opts.out, lines.join('\n') + '\n', 'utf8');
      process.stdout.write(`agentwatch: ${lines.length} lines written to ${opts.out}\n`);
    } else {
      process.stdout.write(lines.join('\n') + '\n');
    }
  });

// --- Safety ----------------------------------------------------------------

program
  .command('panic')
  .description('EMERGENCY: terminate all Coding Agent processes within 3s.')
  .option('--reason <text>', 'Optional human-readable reason recorded in audit log.')
  .action(async (opts: { reason?: string }) => {
    const path = await import('node:path');
    const os = await import('node:os');
    const fs = await import('node:fs/promises');
    const pidFile = path.join(os.homedir(), '.agentwatch', 'daemon.pid');
    try {
      const pidStr = await fs.readFile(pidFile, 'utf8');
      const pid = parseInt(pidStr, 10);
      if (Number.isFinite(pid)) {
        // Send SIGUSR1 — the daemon treats this as a panic trigger.
        process.kill(pid, 'SIGUSR1');
        process.stdout.write(
          `agentwatch: panic triggered on PID ${pid} (reason: ${opts.reason ?? 'manual'})\n`,
        );
        process.exit(0);
      }
    } catch (err) {
      process.stderr.write(`agentwatch: panic failed: ${(err as Error).message}\n`);
      process.exit(1);
    }
  });

program
  .command('policy')
  .description('View or edit the local risk policy (default: opens $EDITOR).')
  .option('--show', 'Print current policy as JSON.', false)
  .option('--set <json>', 'Replace policy from a JSON string.')
  .action(async (opts: { show?: boolean; set?: string }) => {
    const { readPolicy, writePolicy } = await import('./cli-commands.js');
    if (opts.set !== undefined) {
      const r = await writePolicy(opts.set);
      process.stdout.write(`agentwatch: policy written to ${r.path}\n`);
      return;
    }
    const p = await readPolicy();
    if (opts.show === true) {
      process.stdout.write(p.exists ? JSON.stringify(p.raw, null, 2) + '\n' : '# no policy.json yet\n');
      return;
    }
    // Default: open in $EDITOR.
    const editor = process.env['EDITOR'] ?? 'notepad';
    const { spawn } = await import('node:child_process');
    const child = spawn(editor, [p.path], { stdio: 'inherit' });
    await new Promise<void>((resolve) => {
      child.on('exit', () => resolve());
    });
  });

// --- Observability ---------------------------------------------------------

program
  .command('logs')
  .description('Stream daemon logs (default: last 100 lines; -f to follow).')
  .option('-f, --follow', 'Follow log output (like tail -f).', false)
  .option('-n, --lines <n>', 'Number of lines to show initially.', '100')
  .action(async (opts: { follow?: boolean; lines?: string }) => {
    const { tailAudit, readAuditSize } = await import('./cli-commands.js');
    const lines = parseInt(opts.lines ?? '100', 10);
    const out = await tailAudit(Number.isFinite(lines) ? lines : 100);
    for (const line of out) process.stdout.write(line + '\n');
    if (!opts.follow) return;
    // Follow mode: poll every second and emit new lines.
    const size = await readAuditSize();
    let seen = size.lines;
    setInterval(async () => {
      const next = await tailAudit(seen + 100);
      for (let i = seen; i < next.length; i++) process.stdout.write(next[i]! + '\n');
      seen = next.length;
    }, 1000).unref();
    await new Promise(() => undefined);
  });

program
  .command('doctor')
  .description('Run diagnostics: network, dependencies, permissions, hook registration.')
  .action(async () => {
    const { readDaemonStatus, readPeerList, readAuditSize, readPolicy } = await import(
      './cli-commands.js'
    );
    const lines: string[] = [];
    const push = (ok: boolean, msg: string): void => {
      lines.push(`  ${ok ? '✅' : '❌'} ${msg}`);
    };

    // 1. Daemon running?
    const status = await readDaemonStatus();
    push(status.running, `daemon running (pid=${status.pid ?? 'n/a'})`);

    // 2. Config dir present?
    const path = await import('node:path');
    const os = await import('node:os');
    const fs = await import('node:fs/promises');
    const configDir = path.join(os.homedir(), '.agentwatch');
    try {
      const st = await fs.stat(configDir);
      push(st.isDirectory(), `config dir present (${configDir})`);
    } catch {
      push(false, `config dir missing (${configDir})`);
    }

    // 3. Opencode hook installed?
    const opencodePlugin = path.join(os.homedir(), '.opencode', 'plugins', 'agentwatch.ts');
    try {
      await fs.stat(opencodePlugin);
      push(true, 'opencode hook installed');
    } catch {
      push(false, 'opencode hook NOT installed');
    }

    // 4. Audit log writable?
    const audit = await readAuditSize();
    push(audit.bytes >= 0, `audit log accessible (${audit.lines} entries, ${audit.bytes} bytes)`);

    // 5. Policy file present?
    const policy = await readPolicy();
    push(policy.exists, `policy file ${policy.exists ? 'present' : 'missing'}`);

    // 6. Peers paired?
    const peers = await readPeerList();
    push(peers.length > 0, `${peers.length} paired device(s)`);

    // 7. Node version.
    const major = parseInt(process.versions.node.split('.')[0] ?? '0', 10);
    push(major >= 22, `node ${process.versions.node} (>= 22 required)`);

    process.stdout.write('\n  AgentWatch doctor\n  ==================\n\n');
    for (const l of lines) process.stdout.write(l + '\n');
    process.stdout.write('\n');
    process.exit(0);
  });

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

/** Pretty-print a status payload for `agentwatch status` (no --json). */
function formatStatus(s: import('./cli-commands.js').DaemonStatus & {
  sessions: ReadonlyArray<{ id: string; adapter: string; state: string; label: string }>;
  peers: ReadonlyArray<{ peer_id: string; paired_at: number }>;
}): string {
  const lines: string[] = [];
  lines.push('  AgentWatch daemon');
  lines.push('  =================');
  if (!s.running) {
    lines.push('');
    lines.push('  ❌ daemon is not running');
    lines.push(`     (last known pid: ${s.pid ?? 'n/a'})`);
    return lines.join('\n');
  }
  lines.push('');
  lines.push(`  ✅ running  pid=${s.pid}  uptime=${s.uptime_s ?? '?'}s  hook=${s.hookPort ?? '?'}`);
  if (s.components) {
    lines.push(
      `     policy=${s.components.policyEngine ? 'on' : 'off'}  audit=${s.components.audit ? 'on' : 'off'}`,
    );
  }
  if (s.pending !== undefined) {
    lines.push(`     pending approval roundtrips: ${s.pending}`);
  }
  lines.push('');
  lines.push(`  sessions: ${s.sessions.length}`);
  for (const session of s.sessions.slice(0, 10)) {
    lines.push(`    - ${session.id}  [${session.adapter}]  ${session.label}`);
  }
  if (s.sessions.length > 10) {
    lines.push(`    ... and ${s.sessions.length - 10} more`);
  }
  lines.push('');
  lines.push(`  paired devices: ${s.peers.length}`);
  for (const p of s.peers) {
    lines.push(`    - ${p.peer_id}  (paired ${new Date(p.paired_at).toISOString()})`);
  }
  return lines.join('\n');
}

program.parseAsync(process.argv).catch((err: unknown) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`agentwatch: fatal: ${msg}\n`);
  process.exit(1);
});
