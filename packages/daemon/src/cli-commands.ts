// AgentWatch daemon — v0.2 β — CLI command implementations.
//
// All commands in this file operate against a *running* daemon (read
// its pid file, talk to the hook server's /status endpoint, etc.) or
// read on-disk state directly. They never need to spawn a daemon.

import { readFile, writeFile, mkdir, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CONFIG_DIR = join(homedir(), '.agentwatch');
const PID_FILE = join(CONFIG_DIR, 'daemon.pid');

export interface DaemonStatus {
  readonly running: boolean;
  readonly pid?: number;
  readonly uptime_s?: number;
  readonly hookPort?: number;
  readonly pending?: number;
  readonly components?: {
    readonly policyEngine: boolean;
    readonly audit: boolean;
  };
  readonly sessions?: ReadonlyArray<{
    readonly id: string;
    readonly adapter: string;
    readonly state: string;
    readonly label: string;
  }>;
  readonly peers?: ReadonlyArray<{
    readonly peer_id: string;
    readonly paired_at: number;
  }>;
  readonly error?: string;
}

export async function readDaemonStatus(): Promise<DaemonStatus> {
  let pid: number | undefined;
  try {
    const raw = await readFile(PID_FILE, 'utf8');
    const parsed = parseInt(raw, 10);
    if (Number.isFinite(parsed)) pid = parsed;
  } catch {
    return { running: false };
  }
  if (pid === undefined) return { running: false };
  // Check if the process is alive.
  try {
    process.kill(pid, 0);
  } catch {
    return { running: false, pid };
  }
  // Hit /status on a few likely ports.
  for (let port = 59700; port < 59800; port++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/status`, {
        signal: AbortSignal.timeout(500),
      });
      if (res.ok) {
        const body = (await res.json()) as Record<string, unknown>;
        return {
          running: true,
          pid,
          hookPort: typeof body['port'] === 'number' ? (body['port'] as number) : port,
          uptime_s: typeof body['uptime_s'] === 'number' ? (body['uptime_s'] as number) : undefined,
          pending: typeof body['pending'] === 'number' ? (body['pending'] as number) : undefined,
          components: body['components'] as DaemonStatus['components'],
        };
      }
    } catch {
      // try next
    }
  }
  return { running: true, pid };
}

export async function listSessions(): Promise<
  Array<{ id: string; adapter: string; state: string; cwd: string; label: string }>
> {
  // Probe /status on the hook server and ask it to dump its session
  // list via the discovery + session-manager pair. We do not have a
  // dedicated endpoint yet, so we use a quick JSON scan of the audit
  // log to find recent session ids.
  const audit = join(CONFIG_DIR, 'audit', 'current.jsonl');
  let raw: string;
  try {
    raw = await readFile(audit, 'utf8');
  } catch {
    return [];
  }
  const sessions = new Map<string, { adapter: string; cwd: string; label: string }>();
  for (const line of raw.split('\n')) {
    if (line.length === 0) continue;
    try {
      const rec = JSON.parse(line) as {
        type?: string;
        session?: string;
        fields?: { tool?: string };
      };
      if (rec.type === 'permission_decision' && rec.session) {
        if (!sessions.has(rec.session)) {
          sessions.set(rec.session, {
            adapter: 'unknown',
            cwd: '',
            label: rec.fields?.tool ?? 'session',
          });
        }
      }
    } catch {
      // ignore
    }
  }
  return [...sessions.entries()].map(([id, info]) => ({
    id,
    adapter: info.adapter,
    state: 'recorded',
    cwd: info.cwd,
    label: info.label,
  }));
}

export async function readPeerList(): Promise<
  Array<{ peer_id: string; paired_at: number }>
> {
  const dir = join(CONFIG_DIR, 'keys', 'peers');
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return [];
  }
  const out: Array<{ peer_id: string; paired_at: number }> = [];
  for (const f of files.filter((x) => x.endsWith('.json'))) {
    try {
      const raw = await readFile(join(dir, f), 'utf8');
      const peer = JSON.parse(raw) as { peer_id?: string; paired_at?: number };
      if (peer.peer_id) {
        out.push({ peer_id: peer.peer_id, paired_at: peer.paired_at ?? 0 });
      }
    } catch {
      // skip
    }
  }
  return out;
}

export async function readPolicy(): Promise<{
  path: string;
  exists: boolean;
  raw: unknown;
}> {
  const p = join(CONFIG_DIR, 'policy.json');
  try {
    const raw = await readFile(p, 'utf8');
    return { path: p, exists: true, raw: JSON.parse(raw) };
  } catch {
    return { path: p, exists: false, raw: null };
  }
}

export async function writePolicy(json: string): Promise<{ path: string; ok: true }> {
  const p = join(CONFIG_DIR, 'policy.json');
  await mkdir(CONFIG_DIR, { recursive: true });
  // Validate the JSON before writing.
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('policy: must be a JSON object');
  }
  await writeFile(p, JSON.stringify(parsed, null, 2), 'utf8');
  return { path: p, ok: true };
}

export async function unpairAll(peerId?: string): Promise<{
  removed: number;
}> {
  const dir = join(CONFIG_DIR, 'keys', 'peers');
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return { removed: 0 };
  }
  let removed = 0;
  for (const f of files.filter((x) => x.endsWith('.json'))) {
    try {
      const raw = await readFile(join(dir, f), 'utf8');
      const peer = JSON.parse(raw) as { peer_id?: string };
      if (peerId === undefined || peer.peer_id === peerId) {
        const { unlink } = await import('node:fs/promises');
        await unlink(join(dir, f));
        removed += 1;
      }
    } catch {
      // skip
    }
  }
  return { removed };
}

export async function tailAudit(lines = 100): Promise<string[]> {
  const p = join(CONFIG_DIR, 'audit', 'current.jsonl');
  let raw: string;
  try {
    raw = await readFile(p, 'utf8');
  } catch {
    return [];
  }
  const arr = raw.split('\n').filter((l) => l.length > 0);
  return arr.slice(-lines);
}

export async function readAuditSize(): Promise<{ bytes: number; lines: number }> {
  const p = join(CONFIG_DIR, 'audit', 'current.jsonl');
  try {
    const st = await stat(p);
    const raw = await readFile(p, 'utf8');
    return { bytes: st.size, lines: raw.split('\n').filter((l) => l.length > 0).length };
  } catch {
    return { bytes: 0, lines: 0 };
  }
}
