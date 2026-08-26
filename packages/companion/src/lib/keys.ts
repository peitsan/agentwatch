// IPC wrappers around the Rust commands in src-tauri/src/commands.rs.
// We only call `invoke` when we are inside the Tauri shell.

import { invoke as tauriInvoke } from '@tauri-apps/api/core'
import { isTauri } from './tauri'

export interface X25519Keypair {
  seed_b64: string
  public_b64: string
}

export interface Ed25519Keypair {
  seed_b64: string
  public_b64: string
  secret_b64: string
}

export async function generatePeerId(): Promise<string> {
  if (!isTauri()) {
    // Browser fallback: use Web Crypto for a peer id.
    const buf = new Uint8Array(16)
    crypto.getRandomValues(buf)
    return base64Url(buf)
  }
  return (await tauriInvoke('generate_peer_id')) as string
}

export async function generateX25519Keypair(): Promise<X25519Keypair> {
  if (!isTauri()) {
    // Browser fallback: ECDH P-256 export (web crypto).
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey'])
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))
    return {
      seed_b64: '<webcrypto>', // we cannot export the private seed; the WS server uses ECDH anyway
      public_b64: base64Url(raw),
    }
  }
  return (await tauriInvoke('generate_x25519_keypair')) as X25519Keypair
}

export async function generateEd25519Keypair(): Promise<Ed25519Keypair> {
  if (!isTauri()) {
    // Browser fallback: Ed25519 via Web Crypto (where supported)
    const kp = await crypto.subtle.generateKey({ name: 'Ed25519' } as any, true, ['sign', 'verify'])
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))
    return {
      seed_b64: '<webcrypto>',
      public_b64: base64Url(raw),
      secret_b64: '<webcrypto>',
    }
  }
  return (await tauriInvoke('generate_ed25519_keypair')) as Ed25519Keypair
}

function base64Url(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i])
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}
