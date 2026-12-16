/**
 * The counts strip at the top of a review, matching the one on a manager
 * profile: a grid that divides evenly at every width — three across on a
 * phone, six across on a desktop.
 *
 * `note` carries the comparison that makes a number mean something. "2,327.24"
 * says nothing on its own; "11th of 12" is the fact.
 */

export interface Stat {
  label: string;
  value: string;
  note?: string;
  /** Set the value in red, for the one number the section is about. */
  accent?: boolean;
}

export default function StatStrip({ stats }: { stats: Stat[] }) {
  return (
    <div className="grid grid-cols-3 gap-3 lg:grid-cols-6">
      {stats.map((s) => (
        <div
          key={s.label}
          className="border border-rule bg-surface px-2 py-3 text-center sm:px-4 sm:py-4"
        >
          <p className="font-[family-name:var(--wire-mono)] text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted sm:tracking-[0.16em]">
            {s.label}
          </p>
          <p
            className={`mt-1 font-[family-name:var(--wire-display)] text-xl font-extrabold tabular-nums sm:text-2xl ${
              s.accent ? "text-result" : "text-ink"
            }`}
          >
            {s.value}
          </p>
          {s.note && (
            <p className="mt-0.5 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.06em] text-ink-faint">
              {s.note}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}
