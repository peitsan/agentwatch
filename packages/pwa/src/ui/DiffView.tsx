/**
 * v0.1 α scaffold — see RFC 001 §7.1
 *
 * Line-level diff. v0.1 uses split-by-newline + colour-by-line, which
 * is enough for "added 3 lines, removed 1 line" previews in approval
 * cards. v0.2 will swap in a Myers diff (e.g. `diff-match-patch`) for
 * inline hunk rendering.
 */

export type DiffViewProps = {
  readonly before: string;
  readonly after: string;
};

type DiffLine = {
  readonly kind: 'context' | 'add' | 'del';
  readonly text: string;
};

function lineDiff(before: string, after: string): DiffLine[] {
  const a = before.split('\n');
  const b = after.split('\n');
  const max = Math.max(a.length, b.length);
  const out: DiffLine[] = [];
  for (let i = 0; i < max; i += 1) {
    const av = a[i];
    const bv = b[i];
    if (av === bv) {
      if (av !== undefined) out.push({ kind: 'context', text: av });
      continue;
    }
    if (av !== undefined) out.push({ kind: 'del', text: av });
    if (bv !== undefined) out.push({ kind: 'add', text: bv });
  }
  return out;
}

export function DiffView({ before, after }: DiffViewProps): React.ReactElement {
  const lines = lineDiff(before, after);
  return (
    <pre className="diff-view mono" aria-label="Diff preview">
      {lines.map((line, idx) => (
        <div
          key={idx}
          className={
            line.kind === 'add'
              ? 'diff-line diff-line--add'
              : line.kind === 'del'
                ? 'diff-line diff-line--del'
                : 'diff-line diff-line--context'
          }
        >
          <span className="diff-sigil">
            {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}
          </span>
          <span className="diff-text">{line.text}</span>
        </div>
      ))}
    </pre>
  );
}
