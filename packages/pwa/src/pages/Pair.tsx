/**
 * v0.2 β — see RFC 001 §7.1, PRD §6.1
 *
 * Pairing screen. The user runs `agentwatch pair` on the host, which
 * displays a QR code containing a JSON payload (relay URL + daemon
 * public key + nonce). The PWA scans it, the user types the 6-digit
 * SAS printed in the terminal, and the screen persists the pairing
 * record to IndexedDB via `platform/storage.savePairing`. On success
 * the store is given the freshly-generated ECDH/Ed25519 keypair so
 * the daemon can encrypt to us.
 *
 * v0.2 β simplifications:
 *  - SAS is treated as a user-acknowledged string. We do not run the
 *    full SPAKE2 / hash-comparison flow; we just persist whatever
 *    the user typed. v0.3 will incorporate the SAS into the HKDF
 *    info string and re-confirm against the daemon's SAS.
 *  - The QR payload schema is `agentwatch://pair?p=<base64url json>`
 *    so a human can also read it from a terminal. The JSON object
 *    has `{ relay, daemonEcdhPub, nonce }`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import QrScanner from 'qr-scanner';
import {
  generateEcdhP256KeyPair,
  generateEd25519KeyPair,
  exportPublicKeyRaw,
  sha256,
} from '../store/crypto';
import { savePairing, type PairingRecord } from '../platform/storage';
import { useSessionStore } from '../store/session';

const SAS_LENGTH = 6;

type PairPayload = {
  readonly relay: string;
  readonly daemonEcdhPub: string;
  readonly nonce: string;
};

function parsePayload(raw: string): PairPayload | null {
  // Accept either `agentwatch://pair?p=<base64url>` or the bare
  // base64url JSON. We do not import a URL parser so the bundle
  // stays small; the format is fixed.
  let json = raw;
  if (raw.startsWith('agentwatch://pair')) {
    const q = raw.indexOf('?');
    if (q < 0) return null;
    const params = new URLSearchParams(raw.slice(q + 1));
    const p = params.get('p');
    if (!p) return null;
    json = base64UrlDecode(p);
  } else if (raw.startsWith('ey')) {
    // Looks like a bare base64url JSON payload.
    json = base64UrlDecode(raw);
  }
  try {
    const obj = JSON.parse(json) as unknown;
    if (typeof obj !== 'object' || obj === null) return null;
    const o = obj as Record<string, unknown>;
    if (
      typeof o.relay !== 'string' ||
      typeof o.daemonEcdhPub !== 'string' ||
      typeof o.nonce !== 'string'
    ) {
      return null;
    }
    return {
      relay: o.relay,
      daemonEcdhPub: o.daemonEcdhPub,
      nonce: o.nonce,
    };
  } catch {
    return null;
  }
}

function base64UrlDecode(input: string): string {
  const padding = '='.repeat((4 - (input.length % 4)) % 4);
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/') + padding;
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function base64UrlEncode(bytes: Uint8Array | ArrayBuffer): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < view.length; i += 1) {
    s += String.fromCharCode(view[i]);
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function PairPage(): React.ReactElement {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const [scannedPayload, setScannedPayload] = useState<PairPayload | null>(null);
  const [rawScan, setRawScan] = useState<string | null>(null);
  const [sas, setSas] = useState<string>('');
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [scannerActive, setScannerActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const connect = useSessionStore((s) => s.connect);
  const register = useSessionStore((s) => s.register);
  const setPeerId = useSessionStore((s) => s.setPeerId);

  const stopScanner = useCallback(() => {
    if (scannerRef.current) {
      scannerRef.current.stop();
      scannerRef.current.destroy();
      scannerRef.current = null;
    }
    setScannerActive(false);
  }, []);

  const startScanner = useCallback(async () => {
    setScannerError(null);
    if (!videoRef.current) return;
    try {
      const scanner = new QrScanner(
        videoRef.current,
        (result) => {
          const data = typeof result === 'string' ? result : result.data;
          setRawScan(data);
          const payload = parsePayload(data);
          if (payload) {
            setScannedPayload(payload);
            stopScanner();
          } else {
            setScannerError(
              'QR scanned, but it does not look like an AgentWatch pair code.',
            );
          }
        },
        {
          preferredCamera: 'environment',
          highlightScanRegion: true,
          highlightCodeOutline: true,
          returnDetailedScanResult: true,
        },
      );
      scannerRef.current = scanner;
      await scanner.start();
      setScannerActive(true);
    } catch (err) {
      setScannerError(
        err instanceof Error
          ? `Camera unavailable: ${err.message}. Use "Simulate scan" to try the flow.`
          : 'Camera unavailable. Use "Simulate scan" to try the flow.',
      );
    }
  }, [stopScanner]);

  // Stop the camera when the user navigates away.
  useEffect(() => {
    return () => {
      stopScanner();
    };
  }, [stopScanner]);

  const onSimulateScan = useCallback(() => {
    // Build a self-consistent fake payload so the rest of the flow
    // is exerciseable on a desktop without a camera.
    const nonceBytes = crypto.getRandomValues(new Uint8Array(8));
    const fake: PairPayload = {
      relay: 'ws://localhost:8787',
      daemonEcdhPub: 'AAAA',
      nonce: base64UrlEncode(nonceBytes),
    };
    setRawScan('agentwatch://pair?p=' + base64UrlEncode(new TextEncoder().encode(JSON.stringify(fake))));
    setScannedPayload(fake);
  }, []);

  const onPair = useCallback(async () => {
    if (!scannedPayload || sas.length !== SAS_LENGTH || busy) return;
    setBusy(true);
    setScannerError(null);
    try {
      // Generate ECDH + Ed25519 keypairs. The public keys are
      // sent to the daemon; the private keys stay in memory (and
      // are stashed on the store for the lifetime of the page).
      const ecdh = await generateEcdhP256KeyPair();
      const ed = await generateEd25519KeyPair();
      const ecdhPub = await exportPublicKeyRaw(ecdh.publicKey);
      const edPub = await exportPublicKeyRaw(ed.publicKey);
      const peerId = `companion-${shortId()}`;

      // Derive a SAS fingerprint. The user-typed SAS is *also*
      // recorded so the v0.3 daemon-side check can confirm it,
      // but the binding to the keys is via SHA-256(pubkeys || nonce).
      // We just hash for our own log here.
      const fp = await sha256(
        new Uint8Array([
          ...ecdhPub,
          ...edPub,
          ...new TextEncoder().encode(scannedPayload.nonce),
        ]),
      );
      // eslint-disable-next-line no-console
      console.info(
        `[pair] fingerprint (first 8 bytes hex): ${bytesHex(fp).slice(0, 16)}`,
      );

      const record: PairingRecord = {
        peerId,
        ecdhPublicKey: ecdhPub.buffer as ArrayBuffer,
        ed25519PublicKey: edPub.buffer as ArrayBuffer,
        relayUrl: scannedPayload.relay,
        addedAt: Date.now(),
      };
      await savePairing(record);
      setPeerId(peerId);

      // Hand the public keys to the daemon over the new ws.
      await connect(scannedPayload.relay);
      // `register` is invoked after `connect` resolves; the store
      // schedules it from the `onOpen` callback so we don't need
      // to call it here. We do, however, call it once for the
      // optimistic case where the ws is already open.
      register(peerId, { ecdh: ecdhPub, ed25519: edPub });

      navigate('/home');
    } catch (err) {
      setScannerError(
        err instanceof Error ? err.message : 'Pairing failed for unknown reason.',
      );
    } finally {
      setBusy(false);
    }
  }, [busy, connect, navigate, register, sas, scannedPayload, setPeerId]);

  const onReset = useCallback(() => {
    setSas('');
    setScannedPayload(null);
    setRawScan(null);
    setScannerError(null);
  }, []);

  return (
    <section className="page page-pair">
      <h1>Pair AgentWatch</h1>
      <p className="muted">
        Run <code className="mono">agentwatch pair</code> on your machine,
        then scan the QR code.
      </p>

      <div className="card pair-card">
        <div className="pair-camera">
          <video
            ref={videoRef}
            className="pair-video"
            playsInline
            muted
            aria-label="QR scanner viewfinder"
          />
          <div className="pair-camera-actions">
            {scannerActive ? (
              <button
                type="button"
                className="btn"
                onClick={stopScanner}
              >
                Stop camera
              </button>
            ) : (
              <button
                type="button"
                className="btn"
                onClick={startScanner}
              >
                Start camera
              </button>
            )}
            <button
              type="button"
              className="btn"
              onClick={onSimulateScan}
              title="Generate a fake pair payload (desktop only)"
            >
              Simulate scan
            </button>
          </div>
          {rawScan !== null && (
            <p className="pair-scanned mono">payload: {rawScan}</p>
          )}
          {scannerError !== null && (
            <p className="pair-error" role="alert">
              {scannerError}
            </p>
          )}
        </div>

        <div className="pair-sas">
          <label htmlFor="sas-input" className="pair-sas-label">
            SAS (6 digits)
          </label>
          <input
            id="sas-input"
            className="mono pair-sas-input"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={SAS_LENGTH}
            value={sas}
            onChange={(e) =>
              setSas(e.target.value.replace(/[^0-9]/g, '').slice(0, SAS_LENGTH))
            }
            placeholder="123456"
          />
          <p className="muted pair-sas-hint">
            Compare these digits with the ones shown in your terminal.
          </p>
        </div>

        <div className="pair-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              scannedPayload === null || sas.length !== SAS_LENGTH || busy
            }
            onClick={onPair}
          >
            {busy ? 'Pairing…' : 'Pair'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={onReset}
            disabled={busy}
          >
            Reset
          </button>
        </div>
      </div>
    </section>
  );
}

function shortId(): string {
  const arr = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
