/**
 * v0.1 α scaffold — see RFC 001 §7.1, PRD §6.1
 *
 * Pairing screen. The user scans the QR shown by the Daemon (`agentwatch
 * pair`), then types the 6-digit SAS printed on the terminal. v0.1
 * renders the camera viewfinder, the SAS digit grid, and the action
 * buttons. The actual qr-scanner integration is left as a console.log
 * stub per the v0.1 scope.
 */
import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const SAS_LENGTH = 6;

export function PairPage(): React.ReactElement {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [scannedPayload, setScannedPayload] = useState<string | null>(null);
  const [sas, setSas] = useState<string>('');
  const [scannerError, setScannerError] = useState<string | null>(null);
  const navigate = useNavigate();

  const startScanner = useCallback(async () => {
    setScannerError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      // v0.1 α: real qr-scanner decode loop lands in v0.2. For now we
      // just log that the camera is live so the integration is obvious.
      // eslint-disable-next-line no-console
      console.log('[pair] camera stream acquired, awaiting QR scan…');
    } catch (err) {
      setScannerError(
        err instanceof Error ? err.message : 'Could not access camera.',
      );
    }
  }, []);

  const onSimulateScan = useCallback(() => {
    const fake = `agentwatch://pair?p=${Math.random().toString(36).slice(2, 10)}`;
    // eslint-disable-next-line no-console
    console.log('[pair] scanned payload:', fake);
    setScannedPayload(fake);
  }, []);

  const onPair = useCallback(() => {
    if (sas.length !== SAS_LENGTH || scannedPayload === null) return;
    // v0.1 α: skip handshake. v0.2 will run X25519 + SAS check.
    navigate('/home');
  }, [navigate, sas, scannedPayload]);

  const onReset = useCallback(() => {
    setSas('');
    setScannedPayload(null);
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
            <button type="button" className="btn" onClick={startScanner}>
              Start camera
            </button>
            <button
              type="button"
              className="btn"
              onClick={onSimulateScan}
              title="v0.1 α: simulates a successful QR scan"
            >
              Simulate scan
            </button>
          </div>
          {scannedPayload !== null && (
            <p className="pair-scanned mono">payload: {scannedPayload}</p>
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
            disabled={scannedPayload === null || sas.length !== SAS_LENGTH}
            onClick={onPair}
          >
            Pair
          </button>
          <button type="button" className="btn" onClick={onReset}>
            Reset
          </button>
        </div>
      </div>
    </section>
  );
}
