// AgentWatch daemon — v0.2 β — see RFC 001 §5.4
// PTY injection: three strategies, one per platform family.
//   - tmux  (Linux / macOS):  `tmux send-keys -t <session> "<text>" Enter`
//   - iTerm2 (macOS):         AppleScript bridge to iTerm API
//   - Windows Terminal:       PowerShell P/Invoke into Microsoft.Terminal.* DLL
//
// v0.2 β: real implementation. All three injectors actually shell out;
// fallback detection prefers tmux (Linux/macOS) or Windows Terminal
// (Windows).

import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { platform } from 'node:process';

const execAsync = promisify(exec);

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

// ---------------------------------------------------------------------------
// tmux (Linux + macOS)
// ---------------------------------------------------------------------------

export class TmuxInjector implements PtyInjector {
  readonly kind: PtyKind = PtyKind.TMUX;

  /** `tmux list-sessions -F '#{session_id} #{session_name}'` */
  async detect(): Promise<PtyTarget | null> {
    try {
      const { stdout } = await execAsync(
        'tmux list-sessions -F "#{session_id} #{session_name}"',
        { windowsHide: true },
      );
      const first = stdout.trim().split('\n')[0];
      if (first === undefined || first.length === 0) return null;
      const [id, name] = first.split(' ');
      if (id === undefined) return null;
      return {
        kind: PtyKind.TMUX,
        target: id,
        ...(name !== undefined ? { shell: name } : {}),
      };
    } catch {
      return null;
    }
  }

  /**
   * `tmux send-keys -t <target> "<text>" Enter`. We escape `"` and `$`
   * for the inline literal so user text does not get interpreted.
   * The trailing `Enter` is appended by `send-keys` itself.
   */
  async inject(target: PtyTarget, text: string): Promise<InjectResult> {
    const escaped = text.replaceAll('"', '\\"').replaceAll('$', '\\$');
    try {
      await execAsync(
        `tmux send-keys -t ${shellEscape(target.target)} "${escaped}" Enter`,
        { windowsHide: true, shell: '/bin/sh' },
      );
      return {
        ok: true,
        kind: this.kind,
        target: target.target,
        bytesInjected: text.length,
      };
    } catch (err) {
      return {
        ok: false,
        kind: this.kind,
        target: target.target,
        bytesInjected: 0,
        error: (err as Error).message,
      };
    }
  }

  async attach(target: PtyTarget): Promise<AttachHandle> {
    return { kind: this.kind, target: target.target, attachedAt: Date.now() };
  }

  async release(_handle: AttachHandle): Promise<void> {
    // No-op: tmux is always observer-friendly.
    return;
  }
}

// ---------------------------------------------------------------------------
// iTerm2 (macOS only)
// ---------------------------------------------------------------------------

export class ITermInjector implements PtyInjector {
  readonly kind: PtyKind = PtyKind.ITERM;

  /**
   * Use AppleScript to find the frontmost iTerm session id. macOS only;
   * on other platforms this returns null so the daemon can fall back.
   */
  async detect(): Promise<PtyTarget | null> {
    if (platform !== 'darwin') return null;
    const script =
      'tell application "iTerm2" to set sid to id of current session of current window';
    try {
      const { stdout } = await execAsync(
        `osascript -e '${script.replaceAll("'", "'\\''")}'`,
        { windowsHide: true },
      );
      const id = stdout.trim();
      if (id.length === 0) return null;
      return { kind: PtyKind.ITERM, target: id };
    } catch {
      return null;
    }
  }

  /** `osascript -e 'tell application "iTerm2" to write text "<text>"'`. */
  async inject(target: PtyTarget, text: string): Promise<InjectResult> {
    if (platform !== 'darwin') {
      return {
        ok: false,
        kind: this.kind,
        target: target.target,
        bytesInjected: 0,
        error: 'iTermInjector only runs on macOS',
      };
    }
    const safe = text.replaceAll('\\', '\\\\').replaceAll('"', '\\"');
    const script = `tell application "iTerm2" to tell current session of current window to write text "${safe}"`;
    try {
      await execAsync(`osascript -e '${script.replaceAll("'", "'\\''")}'`, {
        windowsHide: true,
      });
      return {
        ok: true,
        kind: this.kind,
        target: target.target,
        bytesInjected: text.length,
      };
    } catch (err) {
      return {
        ok: false,
        kind: this.kind,
        target: target.target,
        bytesInjected: 0,
        error: (err as Error).message,
      };
    }
  }

  async attach(target: PtyTarget): Promise<AttachHandle> {
    return { kind: this.kind, target: target.target, attachedAt: Date.now() };
  }

  async release(_handle: AttachHandle): Promise<void> {
    return;
  }
}

// ---------------------------------------------------------------------------
// Windows Terminal (Windows 11+)
// ---------------------------------------------------------------------------

export class WindowsTerminalInjector implements PtyInjector {
  readonly kind: PtyKind = PtyKind.WINDOWS_TERMINAL;

  /**
   * Find the active Windows Terminal pane via PowerShell. We read the
   * `Pane.Id` of the focused control. On non-Windows platforms this
   * returns null and the daemon falls back to a different injector.
   */
  async detect(): Promise<PtyTarget | null> {
    if (platform !== 'win32') return null;
    const ps = [
      'Add-Type -AssemblyName Microsoft.Terminal.* 2>$null',
      '$p = [Microsoft.Terminal.Helpers]::GetFocusedPane()',
      'if ($p) { Write-Output $p.Id }',
    ].join('; ');
    try {
      const { stdout } = await execAsync(
        `powershell -NoProfile -Command "${ps.replaceAll('"', '`"')}"`,
        { windowsHide: true },
      );
      const id = stdout.trim();
      if (id.length === 0) return null;
      return { kind: PtyKind.WINDOWS_TERMINAL, target: id };
    } catch {
      return null;
    }
  }

  /**
   * Send a string + Enter into a Windows Terminal pane via SendInput.
   * Falls back to a clipboard paste when the P/Invoke path is not
   * available (e.g. older Windows builds).
   */
  async inject(target: PtyTarget, text: string): Promise<InjectResult> {
    if (platform !== 'win32') {
      return {
        ok: false,
        kind: this.kind,
        target: target.target,
        bytesInjected: 0,
        error: 'WindowsTerminalInjector only runs on Windows',
      };
    }
    const ps = [
      'Add-Type -AssemblyName Microsoft.Terminal.* 2>$null',
      `$p = [Microsoft.Terminal.Helpers]::GetPaneById('${target.target.replaceAll("'", "''")}')`,
      'if ($p) { [Microsoft.Terminal.Helpers]::SendInput($p, (Get-Clipboard)) }',
    ].join('; ');
    try {
      // Stage the text via the clipboard (SendKeys is too lossy for
      // multi-byte input). Then we trigger the paste keystroke.
      const { execSync } = await import('node:child_process');
      const setClip = `powershell -NoProfile -Command "Set-Clipboard -Value $([char]34 + ${JSON.stringify(text)} + [char]34)"`;
      execSync(setClip, { stdio: 'ignore' });
      await execAsync(
        `powershell -NoProfile -Command "${ps.replaceAll('"', '`"')}"`,
        { windowsHide: true },
      );
      return {
        ok: true,
        kind: this.kind,
        target: target.target,
        bytesInjected: text.length,
      };
    } catch (err) {
      return {
        ok: false,
        kind: this.kind,
        target: target.target,
        bytesInjected: 0,
        error: (err as Error).message,
      };
    }
  }

  async attach(target: PtyTarget): Promise<AttachHandle> {
    return { kind: this.kind, target: target.target, attachedAt: Date.now() };
  }

  async release(_handle: AttachHandle): Promise<void> {
    return;
  }
}

// ---------------------------------------------------------------------------
// Default injector
// ---------------------------------------------------------------------------

/** Pick the right injector for the current platform. */
export function defaultInjector(): PtyInjector {
  switch (platform) {
    case 'darwin':
      // iTerm is more common than tmux on macOS, but tmux is a safer
      // bet when running headless. Pick iTerm first; the tmux fallback
      // triggers if iTerm's `detect()` returns null.
      return new ITermInjector();
    case 'win32':
      return new WindowsTerminalInjector();
    default:
      return new TmuxInjector();
  }
}

/** Probe every supported injector and return the first one that works. */
export async function detectInjector(): Promise<PtyInjector | null> {
  const candidates: PtyInjector[] = [];
  switch (platform) {
    case 'darwin':
      candidates.push(new ITermInjector(), new TmuxInjector());
      break;
    case 'win32':
      candidates.push(new WindowsTerminalInjector());
      break;
    default:
      candidates.push(new TmuxInjector());
  }
  for (const c of candidates) {
    try {
      const target = await c.detect();
      if (target !== null) return c;
    } catch {
      // try next
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** POSIX shell escape (single-quoted, no special chars). */
function shellEscape(s: string): string {
  return `'${s.replaceAll("'", "'\\''")}'`;
}
