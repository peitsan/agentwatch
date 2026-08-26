/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * Terminal output area. v0.1 renders a simple monospaced preformatted
 * block fed by a `transcript: string[]` prop. v0.2 swaps the body for
 * an xterm.js `Terminal` + `FitAddon` so we get proper PTY behaviour
 * (curses, colour, control sequences). The public props stay stable
 * across versions.
 */
import { useEffect, useRef } from 'react';

export type TerminalProps = {
  readonly transcript: ReadonlyArray<string>;
  readonly onInput: (text: string) => void;
};

export function Terminal({ transcript, onInput }: TerminalProps): React.ReactElement {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.scrollIntoView({ block: 'nearest' });
  }, [transcript.length]);

  return (
    <div className="terminal-placeholder" data-version="v0.1-α">
      <pre className="terminal-output mono" aria-label="Session transcript">
        {transcript.map((line, idx) => (
          <span key={idx} className="terminal-line">
            {line}
            {'\n'}
          </span>
        ))}
      </pre>
      <form
        className="terminal-input-row"
        onSubmit={(event) => {
          event.preventDefault();
          const value = inputRef.current?.value ?? '';
          if (value.length === 0) return;
          onInput(value);
          if (inputRef.current) inputRef.current.value = '';
        }}
      >
        <span className="terminal-prompt mono">$</span>
        <input
          ref={inputRef}
          className="terminal-input mono"
          type="text"
          autoComplete="off"
          spellCheck={false}
          aria-label="Send to agent"
          placeholder="Type a message…"
        />
      </form>
    </div>
  );
}
