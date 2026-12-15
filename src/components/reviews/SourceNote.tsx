/**
 * Provenance, printed rather than filed away.
 *
 * These datasets are transcribed from screenshots by hand, and some figures in
 * them were reconstructed from cumulative totals rather than read directly. A
 * reader comparing a number here against their own memory of the season
 * deserves to know which kind they are looking at, so the source string that
 * every dataset carries is rendered on the page.
 */
export default function SourceNote({ sources }: { sources: string[] }) {
  const present = sources.filter((s) => s && s.trim().length > 0);
  if (present.length === 0) return null;

  return (
    <aside className="border-t border-rule pt-4">
      <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.14em] text-ink-muted">
        Where these numbers came from
      </p>
      {present.map((s) => (
        <p
          key={s}
          className="mt-2 max-w-[80ch] font-[family-name:var(--wire-body)] text-[13px] leading-[1.6] text-ink-muted"
        >
          {s}
        </p>
      ))}
    </aside>
  );
}
