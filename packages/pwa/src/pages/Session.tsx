/**
 * v0.1 α scaffold — see RFC 001 §7.1, PRD §6.1
 *
 * Live session view: transcript on top, input row pinned at the bottom,
 * overflow menu (Take Over / 终止) in the top right. v0.1 ships the
 * layout only; xterm.js lands in v0.2.
 */
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Terminal } from '../ui/Terminal';
import { VoiceInput } from '../ui/VoiceInput';
import { useSessionStore } from '../store/session';

export function SessionPage(): React.ReactElement {
  const { id = '' } = useParams<{ id: string }>();
  const session = useSessionStore((s) =>
    s.sessions.find((item) => item.id === id),
  );
  const sendMessage = useSessionStore((s) => s.sendMessage);
  const [menuOpen, setMenuOpen] = useState(false);

  const transcript = useMemo<ReadonlyArray<string>>(
    () => [
      `[${new Date().toISOString()}] connected to ${session?.agent ?? 'agent'}`,
      'agent: ready.',
    ],
    [session?.agent],
  );

  return (
    <section className="page page-session">
      <header className="session-head">
        <h1>{session?.title ?? `Session ${id}`}</h1>
        <div className="session-menu">
          <button
            type="button"
            className="btn"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            ⋯
          </button>
          {menuOpen && (
            <ul className="menu" role="menu">
              <li role="menuitem">
                <button type="button" className="btn">
                  Take Over
                </button>
              </li>
              <li role="menuitem">
                <button type="button" className="btn btn-danger">
                  终止
                </button>
              </li>
            </ul>
          )}
        </div>
      </header>

      <Terminal
        transcript={transcript}
        onInput={(text) => sendMessage(id, text)}
      />

      <div className="session-input-bar">
        <VoiceInput onText={() => undefined} />
      </div>
    </section>
  );
}
