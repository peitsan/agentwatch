// AgentWatch daemon — v0.1 α scaffold — see RFC 001 §5.4
// PTY injection: three strategies, one per platform family.
//   - tmux  (Linux / macOS):  `tmux send-keys -t <session> "<text>" Enter`
//   - iTerm2 (macOS):         AppleScript bridge to iTerm API
//   - Windows Terminal:       P/Invoke into Windows.Terminal.dll (Win 11)
//
// v0.1 α STATUS: typed stubs only; no real subprocess is spawned.

export const PtyKind = {
  TMUX: 'tmux',
  ITERM: 'iterm',
  WINDOWS_TERMINAL: 'wt',
  UNKNOWN: 'unknown',
} as const;
export type PtyKind = (typeof PtyKind)[keyof typeof PtyKind];

export interface PtyTarget {
  readonly kind: PtyKind;
  /** tmux session id, iTerm session id, or WT pane GUID. */
  readonly target: string;
  /** Optional explicit shell command (otherwise inherited). */
  readonly shell?: string;
}

/** Result of an injection attempt. */
export interface InjectResult {
  readonly ok: boolean;
  readonly kind: PtyKind;
  readonly target: string;
  readonly bytesInjected: number;
  readonly error?: string;
}

/** Common contract every injector satisfies. */
export interface PtyInjector {
  readonly kind: PtyKind;
  /** Probe the local environment for a viable target. */
  detect(): Promise<PtyTarget | null>;
  /** Inject a string + Enter into the target. */
  inject(target: PtyTarget, text: string): Promise<InjectResult>;
  /** Optional: take over the pane (becomes the active Controller). */
  attach?(target: PtyTarget): Promise<AttachHandle>;
  /** Release the pane back to the user / Observer. */
  release?(handle: AttachHandle): Promise<void>;
}

/** Opaque handle returned by {@link PtyInjector.attach}. */
export interface AttachHandle {
  readonly kind: PtyKind;
  readonly target: string;
  readonly attachedAt: number;
}

/** Shared not-implemented error to keep the stubs small. */
function notImplemented(kind: PtyKind, method: string): never {
  throw new Error(`${kind} injector.${method} is not implemented in v0.1 α (see RFC 001 §5.4)`);
}

// ---------------------------------------------------------------------------
// tmux (Linux + macOS)
// ---------------------------------------------------------------------------

export class TmuxInjector implements PtyInjector {
  readonly kind: PtyKind = PtyKind.TMUX;

  async detect(): Promise<PtyTarget | null> {
    // TODO(v0.2): `tmux list-sessions -F '#{session_id} #{session_name}'`
    notImplemented(this.kind, 'detect');
  }

  async inject(_target: PtyTarget, _text: string): Promise<InjectResult> {
    // TODO(v0.2): `tmux send-keys -t <target> "<text>" Enter`
    notImplemented(this.kind, 'inject');
  }

  async attach(_target: PtyTarget): Promise<AttachHandle> {
    notImplemented(this.kind, 'attach');
  }

  async release(_handle: AttachHandle): Promise<void> {
    notImplemented(this.kind, 'release');
  }
}

// ---------------------------------------------------------------------------
// iTerm2 (macOS only)
// ---------------------------------------------------------------------------

export class ITermInjector implements PtyInjector {
  readonly kind: PtyKind = PtyKind.ITERM;

  async detect(): Promise<PtyTarget | null> {
    // TODO(v0.2): `osascript -e 'tell application "iTerm2" to ...'`
    notImplemented(this.kind, 'detect');
  }

  async inject(_target: PtyTarget, _text: string): Promise<InjectResult> {
    notImplemented(this.kind, 'inject');
  }

  async attach(_target: PtyTarget): Promise<AttachHandle> {
    notImplemented(this.kind, 'attach');
  }

  async release(_handle: AttachHandle): Promise<void> {
    notImplemented(this.kind, 'release');
  }
}

// ---------------------------------------------------------------------------
// Windows Terminal (Windows 11+)
// ---------------------------------------------------------------------------

export class WindowsTerminalInjector implements PtyInjector {
  readonly kind: PtyKind = PtyKind.WINDOWS_TERMINAL;

  async detect(): Promise<PtyTarget | null> {
    // TODO(v0.2): enumerate panes via P/Invoke into Microsoft.Terminal.*.
    notImplemented(this.kind, 'detect');
  }

  async inject(_target: PtyTarget, _text: string): Promise<InjectResult> {
    notImplemented(this.kind, 'inject');
  }

  async attach(_target: PtyTarget): Promise<AttachHandle> {
    notImplemented(this.kind, 'attach');
  }

  async release(_handle: AttachHandle): Promise<void> {
    notImplemented(this.kind, 'release');
  }
}

/** Pick the right injector for the current platform. v0.1 α picks tmux by default. */
export function defaultInjector(): PtyInjector {
  // v0.2 β: detect `process.platform` → 'darwin' / 'win32' / others.
  return new TmuxInjector();
}
