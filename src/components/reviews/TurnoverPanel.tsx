import type { ReviewTransaction } from "@/lib/season-review";
import type { TurnoverSummary } from "@/lib/season-metrics";
import type { GradedMove } from "@/lib/review-grades";
import GradeBadge from "@/components/reviews/GradeBadge";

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
 *
 * Each move is graded on what followed it: the points the new man went on to
 * score in this manager's starting lineup, less the points the dropped man
 * went on to score in somebody else's. A move nobody can place against a
 * weekly roster shows a dash, never an F.
 */
export default function TurnoverPanel({
  turnover,
  transactions,
  grades,
  incomplete,
}: {
  turnover: TurnoverSummary;
  transactions: ReviewTransaction[];
  /** Graded moves for this manager. Falls back to the plain log when absent. */
  grades?: GradedMove[];
  /** Why this log is known to be partial, if it is. */
  incomplete?: string;
}) {
  const ordered: (ReviewTransaction & Partial<GradedMove>)[] =
    grades && grades.length > 0
      ? grades
      : [...transactions].sort((a, b) => b.date.localeCompare(a.date));
  const graded = Boolean(grades && grades.length > 0);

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
            {/* On a phone the grade finishes the date line and the names take
                a line of their own: squeezed into one row, two long surnames
                and a badge wrap into an unreadable stack. */}
            {graded && (
              <span className="order-3 ml-auto flex shrink-0 items-baseline gap-2 sm:order-4">
                <span className="font-[family-name:var(--wire-mono)] text-[10px] tabular-nums text-ink-faint">
                  {t.grade ? netLabel(t.net ?? 0) : ""}
                </span>
                <GradeBadge grade={t.grade ?? null} title={moveTitle(t)} />
              </span>
            )}
            <span className="order-4 w-full min-w-0 sm:order-3 sm:w-auto sm:flex-1">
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

/** The net, signed, or a dash when it is exactly nothing. */
function netLabel(net: number): string {
  if (Math.abs(net) < 0.05) return "\u00b10";
  return `${net > 0 ? "+" : "\u2212"}${Math.abs(net).toFixed(1)}`;
}

/** Plain-English note explaining a move's grade, shown on hover. */
function moveTitle(move: Partial<GradedMove>): string | undefined {
  if (!move.grade) return move.unresolved;
  const parts: string[] = [];
  if (move.added) parts.push(`${move.added} scored ${(move.gained ?? 0).toFixed(1)} in this lineup`);
  if (move.dropped)
    parts.push(
      (move.lost ?? 0) > 0
        ? `${move.dropped} went on to score ${(move.lost ?? 0).toFixed(1)} for a rival`
        : `${move.dropped} never started for anyone else afterwards`
    );
  return parts.join("; ") + ".";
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
