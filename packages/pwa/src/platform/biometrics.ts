/**
 * v0.2 β — see RFC 001 §7.1
 *
 * WebAuthn wrappers used to gate key release.
 *
 * v0.2 β narrows the surface: the companion only needs to *assert*
 * an existing credential (the user already enrolled their device's
 * platform authenticator during pairing). `register()` is left as a
 * thin wrapper around `navigator.credentials.create` so future
 * versions can re-enroll without touching call sites.
 *
 * The actual key release — wrapping the private ECDH/Ed25519 keys
 * with a key derived from the WebAuthn assertion — is *not* wired up
 * yet. v0.2 β succeeds the assertion and returns the assertion
 * payload; the calling store decides whether to release the keys
 * (v0.3 will encrypt the IndexedDB private-key slot with a
 * HKDF-derived wrapping key whose input is the assertion's client
 * data + authenticator data).
 */

export type BiometricAssertion = {
  readonly credentialId: string;
  readonly signature: ArrayBuffer;
  readonly authenticatorData: ArrayBuffer;
  readonly clientDataJSON: ArrayBuffer;
};

const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_RP_ID =
  typeof location !== 'undefined' ? location.hostname : 'localhost';

export async function isAvailable(): Promise<boolean> {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials !== 'undefined'
  );
}

/**
 * Enroll a new platform credential. The caller supplies the user id
 * (typically the `peerId` from pairing) and a stable, opaque
 * credential id. v0.2 β returns the credential id so the store can
 * persist it; it does not yet store a private-key binding.
 */
export async function register(
  userId: string,
  userName: string,
  rpId: string = DEFAULT_RP_ID,
): Promise<string> {
  if (!(await isAvailable())) {
    throw new Error('WebAuthn is not available in this environment.');
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userIdBytes = new TextEncoder().encode(userId);
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { id: rpId, name: 'AgentWatch Companion' },
      user: {
        id: userIdBytes,
        name: userName,
        displayName: userName,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: DEFAULT_TIMEOUT_MS,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;
  if (!cred) {
    throw new Error('WebAuthn: create() returned null (user cancelled or no authenticator).');
  }
  return bufferToBase64Url(cred.rawId);
}

/**
 * Assert a previously-registered credential. The challenge is
 * random per call. Returns the assertion pieces so the caller can
 * derive a key-wrapping key in v0.3.
 */
export async function authenticate(
  credentialIdB64Url: string,
  rpId: string = DEFAULT_RP_ID,
): Promise<BiometricAssertion> {
  if (!(await isAvailable())) {
    throw new Error('WebAuthn is not available in this environment.');
  }
  const credentialId = base64UrlToBuffer(credentialIdB64Url);
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId,
      allowCredentials: [
        {
          id: credentialId,
          type: 'public-key',
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: DEFAULT_TIMEOUT_MS,
    },
  })) as PublicKeyCredential | null;
  if (!assertion) {
    throw new Error('WebAuthn: get() returned null (user cancelled or no authenticator).');
  }
  const response = assertion.response as AuthenticatorAssertionResponse;
  return {
    credentialId: bufferToBase64Url(assertion.rawId),
    signature: response.signature,
    authenticatorData: response.authenticatorData,
    clientDataJSON: response.clientDataJSON,
  };
}

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) {
    s += String.fromCharCode(bytes[i]);
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBuffer(b64: string): ArrayBuffer {
  const padding = '='.repeat((4 - (b64.length % 4)) % 4);
  const base64 = b64.replace(/-/g, '+').replace(/_/g, '/') + padding;
  const binary = atob(base64);
  const out = new ArrayBuffer(binary.length);
  const view = new Uint8Array(out);
  for (let i = 0; i < binary.length; i += 1) {
    view[i] = binary.charCodeAt(i);
  }
  return out;
}
