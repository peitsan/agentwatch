// AgentWatch daemon — stable peer identity.
//
// On first boot the daemon mints a random peer id (base64url, ~16 bytes)
// and persists it to `<configDir>/peer-id`. Every component (relay
// registration, pairing QR, RPC addressing) uses this id, so a Companion
// can target the daemon even after restarts. Safe to call repeatedly:
// it reads the existing file when present.

import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Mint a fresh daemon peer id (base64url of 16 random bytes). */
export function mintPeerId(): string {
  return `daemon_${randomBytes(12).toString('base64url')}`;
}

/** Read the persisted daemon peer id, or mint + persist one. */
export async function loadOrCreatePeerId(configDir: string): Promise<string> {
  const path = join(configDir, 'peer-id');
  try {
    const existing = (await readFile(path, 'utf8')).trim();
    if (existing.length > 0) return existing;
  } catch {
    // fall through to mint
  }
  const id = mintPeerId();
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, id, 'utf8');
  return id;
}