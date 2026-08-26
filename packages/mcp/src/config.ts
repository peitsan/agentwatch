// AgentWatch MCP server — v0.2 β — configuration resolution.
//
// Config precedence (low → high):
//   1. defaults                       (relay ws://127.0.0.1:8787, no override)
//   2. ~/.agentwatch/config.json      (written by `agentwatch pair` in v0.3)
//   3. environment variables          AW_RELAY_URL / AW_DAEMON_PEER_ID
//
// The Companion peer id is read from ~/.agentwatch/keys/peers/*.json (the
// daemon persists each paired phone there via PairingManager) — or from
// AW_PEER_ID when multiple phones are paired and you target one.

import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface PeerRecord {
  peer_id: string;
  device_name?: string;
  os?: string;
  pub_x25519?: string;
  pub_ed25519?: string;
}

export interface MpcConfig {
  readonly relayUrl: string;
  readonly daemonPeerId: string;
  /** Id of the paired Companion phone to send approvals to. */
  readonly companionPeerId: string;
  readonly peerLabel: string;
}

const AGENTWATCH_DIR = join(homedir(), '.agentwatch');

export async function resolveConfig(): Promise<MpcConfig> {
  // 1) relay url: env override wins; else ~/.agentwatch/config.json; else default.
  const envRelay = process.env['AW_RELAY_URL'];
  let relayUrl = envRelay && envRelay.length > 0 ? envRelay : 'ws://127.0.0.1:8787';
  if (!envRelay || envRelay.length === 0) {
    try {
      const raw = await readFile(join(AGENTWATCH_DIR, 'config.json'), 'utf8');
      const cfg = JSON.parse(raw) as { relayUrl?: string };
      if (typeof cfg.relayUrl === 'string' && cfg.relayUrl.length > 0) {
        relayUrl = cfg.relayUrl;
      }
    } catch {
      // no config file yet — fine
    }
  }

  // 2) targets
  const daemonPeerId =
    process.env['AW_DAEMON_PEER_ID'] ?? (await readDaemonPeerId()) ?? 'mcp-daemon';
  const { peerId, label } = await resolveCompanionPeer();

  return {
    relayUrl,
    daemonPeerId,
    companionPeerId: peerId,
    peerLabel: label,
  };
}

async function readDaemonPeerId(): Promise<string | null> {
  try {
    const raw = await readFile(join(AGENTWATCH_DIR, 'peer-id'), 'utf8');
    const v = raw.trim();
    return v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

/** Pick the paired phone — env override wins, else the first persisted peer. */
async function resolveCompanionPeer(): Promise<{ peerId: string; label: string }> {
  const envPeer = process.env['AW_PEER_ID'];
  if (envPeer && envPeer.length > 0) {
    return { peerId: envPeer, label: envPeer };
  }
  const peersDir = join(AGENTWATCH_DIR, 'keys', 'peers');
  try {
    const files = await readdir(peersDir);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));
    for (const f of jsonFiles) {
      try {
        const raw = await readFile(join(peersDir, f), 'utf8');
        const peer = JSON.parse(raw) as PeerRecord;
        if (typeof peer.peer_id === 'string' && peer.peer_id.length > 0) {
          return {
            peerId: peer.peer_id,
            label: peer.device_name ?? peer.peer_id,
          };
        }
      } catch {
        // try next file
      }
    }
  } catch {
    // no peers dir yet
  }
  return { peerId: '', label: '(none)' };
}