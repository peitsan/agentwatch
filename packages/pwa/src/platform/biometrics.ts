/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * WebAuthn wrappers used to gate key release. v0.1 declares the
 * function signatures; v0.2 will integrate with `store/crypto.ts` so
 * the user's private key is only released after a successful
 * `navigator.credentials.get` call.
 */

export type BiometricAssertion = {
  readonly credentialId: string;
  readonly signature: ArrayBuffer;
  readonly authenticatorData: ArrayBuffer;
  readonly clientDataJSON: ArrayBuffer;
};

export async function isAvailable(): Promise<boolean> {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.credentials !== 'undefined'
  );
}

export async function register(): Promise<void> {
  throw new Error('platform/biometrics.register is not implemented in v0.1 α');
}

export async function authenticate(
  _challenge: ArrayBuffer,
): Promise<BiometricAssertion> {
  void _challenge;
  throw new Error('platform/biometrics.authenticate is not implemented in v0.1 α');
}
