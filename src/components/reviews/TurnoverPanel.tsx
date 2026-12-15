import type { ReviewTransaction } from "@/lib/season-review";
import type { TurnoverSummary } from "@/lib/season-metrics";

/**
 * Roster churn.
 *
 * The count here is rows in the visible transaction log, which is not Yahoo's
 * move count: the log carries drops and other actions that Yahoo counts
 * differently, and the transcription only covers what was on screen. The label
 * says "logged moves" for that reason, and the caveat is printed rather than
 * left for someone to discover by comparing against Yahoo and concluding the
 * site is wrong.
 *
 * Where the capture itself is known to be short — a page nobody screenshotted,
 * a row an advert covered — `incomplete` carries the reason. The count then
 * reads as a floor rather than a total, because the alternative is a number
 * that quietly understates a manager and looks authoritative doing it.
 */
export default function TurnoverPanel({
  turnover,
  transactions,
  incomplete,
}: {
  turnover: TurnoverSummary;
  transactions: ReviewTransaction[];
  /** Why this log is known to be partial, if it is. */
  incomplete?: string;
}) {
  const ordered = [...transactions].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="border border-rule bg-surface">
      <div className="grid grid-cols-2 border-b border-rule sm:grid-cols-4">
        <Figure
          label="Logged moves"
          value={`${incomplete ? "≥" : ""}${turnover.loggedMoves}`}
          note={incomplete ? "capture is partial" : undefined}
        />
        <Figure
          label="Players added"
          value={`${incomplete ? "≥" : ""}${turnover.adds}`}
        />
        <Figure
          label="Waiver claims"
          value={String(turnover.waiverClaims)}
          note={`${turnover.freeAgentAdds} free agents`}
        />
        <Figure
          label="Adds still held"
          value={`${turnover.addsRetained}/${turnover.adds}`}
          note="on the final roster"
        />
      </div>

      <p className="border-b border-rule px-4 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
        Transcribed from the visible log. The log contains drops and other
        actions, so this total is not Yahoo&rsquo;s move count.
      </p>

      {incomplete && (
        <p className="border-b border-rule bg-paper px-4 py-2 font-[family-name:var(--wire-body)] text-[13px] leading-[1.6] text-ink-soft">
          <span className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-punishment">
            Partial capture ·{" "}
          </span>
          {incomplete} The moves below are the ones on record; there were more.
        </p>
      )}

      <ul className="divide-y divide-rule">
        {ordered.map((t, i) => (
          <li
            key={`${t.date}-${t.added ?? ""}-${t.dropped ?? ""}-${i}`}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2 text-[14px]"
          >
            <span className="w-20 shrink-0 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.08em] text-ink-muted">
              {t.date}
            </span>
            <span className="w-14 shrink-0 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-faint">
              {t.type}
            </span>
            <span className="min-w-0">
              {t.added && <span className="text-money">+ {t.added}</span>}
              {t.added && t.dropped && <span className="mx-2 text-ink-faint">/</span>}
              {t.dropped && <span className="text-result">&minus; {t.dropped}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-b border-r border-rule px-4 py-3 last:border-r-0 sm:border-b-0">
      <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.12em] text-ink-muted">
        {label}
      </p>
      <p className="mt-1 font-[family-name:var(--wire-display)] text-2xl font-extrabold tabular-nums text-ink">
        {value}
      </p>
      {note && (
        <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.06em] text-ink-faint">
          {note}
        </p>
      )}
    </div>
  );
}
