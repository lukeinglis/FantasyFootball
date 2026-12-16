import type { LineupMetrics, WeekLineupAnalysis } from "@/lib/season-metrics";
import { formatPoints } from "@/lib/format";
import { POS_COLORS } from "@/lib/positions";

/**
 * What the lineup card cost.
 *
 * Every number here is hindsight. Nobody knew on Sunday morning which of two
 * quarterbacks would go for forty, and a manager who left points on the bench
 * is not thereby a bad manager — he is a manager, which is the job. The page
 * says so rather than implying the opposite by printing the shortfall alone.
 *
 * The flippable count is the number that actually matters: points left on the
 * bench in a week you won by sixty are a curiosity, and points left on the
 * bench in a week you lost by three are the season.
 */
export default function LineupPanel({
  lineups,
  weekLabel,
}: {
  lineups: LineupMetrics;
  /** Opponent score per week, for the worst-week breakdown. */
  weekLabel?: (week: number) => string;
}) {
  const { efficiency, totalPointsLeftOnBench, flippableLosses, qbDeltaTotal, worstWeek } =
    lineups;

  const qbWeeks = lineups.weeks.filter((w) => (w.qbDelta ?? 0) > 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure
          label="Lineup efficiency"
          value={efficiency != null ? `${Math.round(efficiency * 100)}%` : "—"}
          note="actual of optimal"
        />
        <Figure
          label="Left on bench"
          value={
            totalPointsLeftOnBench != null
              ? formatPoints(totalPointsLeftOnBench)
              : "—"
          }
          note="optimal minus actual"
        />
        <Figure
          label="Flippable losses"
          value={String(flippableLosses.length)}
          note={
            flippableLosses.length > 0
              ? `weeks ${flippableLosses.join(", ")}`
              : "none were reachable"
          }
          accent
        />
        <Figure
          label="QB choice cost"
          value={qbDeltaTotal != null ? formatPoints(qbDeltaTotal) : "—"}
          note={`over ${qbWeeks.length} ${qbWeeks.length === 1 ? "week" : "weeks"}`}
        />
      </div>

      <p className="font-[family-name:var(--wire-body)] text-[15px] leading-[1.6] text-ink-soft">
        {flippableLosses.length === 0 ? (
          <>
            Not one loss was reachable with a perfect lineup. Every defeat was by
            a margin the bench could not have covered, which is a harsher
            finding than a bad week of lineup setting: the roster, not the
            lineup card, lost these games.
          </>
        ) : (
          <>
            {flippableLosses.length === 1 ? "One loss" : `${flippableLosses.length} losses`}{" "}
            would have been {flippableLosses.length === 1 ? "a win" : "wins"} with
            the optimal lineup. That is hindsight, not proof of bad management —
            nobody sets a lineup knowing Sunday&rsquo;s results.
          </>
        )}
      </p>

      {qbWeeks.length > 0 && (
        <div className="border border-rule bg-surface">
          <h3 className="border-b border-ink px-4 py-2 font-[family-name:var(--wire-display)] text-[13px] font-extrabold uppercase tracking-[0.08em]">
            The quarterback the other one outscored
          </h3>
          <ul className="divide-y divide-rule">
            {qbWeeks.map((w) => (
              <li
                key={w.week}
                className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-4 py-2 text-[14px]"
              >
                <span className="w-14 shrink-0 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
                  Week {w.week}
                </span>
                <span className="text-ink">
                  Started <strong className="font-semibold">{w.startedQb?.player}</strong>{" "}
                  <span className="tabular-nums text-ink-muted">
                    ({formatPoints(w.startedQb?.points ?? 0)})
                  </span>
                </span>
                <span className="text-ink-faint">over</span>
                <span className="text-ink">
                  <strong className="font-semibold">{w.bestQb?.player}</strong>{" "}
                  <span className="tabular-nums text-ink-muted">
                    ({formatPoints(w.bestQb?.points ?? 0)})
                  </span>
                </span>
                <span className="ml-auto font-[family-name:var(--wire-mono)] text-[12px] tabular-nums text-result">
                  &minus;{formatPoints(w.qbDelta ?? 0)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {worstWeek && <WorstWeek week={worstWeek} label={weekLabel?.(worstWeek.week)} />}
    </div>
  );
}

/** The single week where the optimal lineup and the actual one diverged most. */
function WorstWeek({
  week,
  label,
}: {
  week: WeekLineupAnalysis;
  label?: string;
}) {
  if (!week.optimalLineup) return null;

  return (
    <div className="border border-rule bg-surface">
      <h3 className="border-b border-ink px-4 py-2 font-[family-name:var(--wire-display)] text-[13px] font-extrabold uppercase tracking-[0.08em]">
        Week {week.week}: the costliest lineup card
        {label && (
          <span className="ml-2 font-[family-name:var(--wire-mono)] text-[10px] font-normal normal-case tracking-[0.06em] text-ink-muted">
            {label}
          </span>
        )}
      </h3>

      <table className="w-full border-collapse text-left">
        <caption className="sr-only">
          The highest-scoring legal lineup available in week {week.week}
        </caption>
        <thead>
          <tr className="border-b border-rule">
            <th scope="col" className="px-4 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Slot
            </th>
            <th scope="col" className="px-2 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Player
            </th>
            <th scope="col" className="px-4 py-2 text-right font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Points
            </th>
          </tr>
        </thead>
        <tbody>
          {week.optimalLineup.map((slot) => (
            <tr
              key={`${slot.slot}-${slot.player}`}
              className="border-b border-rule last:border-b-0"
            >
              <td className="px-4 py-1.5">
                <span
                  className={`inline-block border px-1.5 py-0.5 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.06em] ${
                    POS_COLORS[slot.position] ?? "border-rule bg-paper text-ink-soft"
                  }`}
                >
                  {slot.slot}
                </span>
              </td>
              <td className="px-2 py-1.5 text-[14px] text-ink">
                {slot.player}
                {!slot.started && (
                  <span className="ml-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-result">
                    benched
                  </span>
                )}
              </td>
              <td className="px-4 py-1.5 text-right text-[14px] tabular-nums text-ink">
                {formatPoints(slot.points)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-ink">
            <td colSpan={2} className="px-4 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Optimal {formatPoints(week.optimal ?? 0)} &middot; actual{" "}
              {formatPoints(week.actual)}
            </td>
            <td className="px-4 py-2 text-right font-[family-name:var(--wire-display)] text-[15px] font-extrabold tabular-nums text-result">
              &minus;{formatPoints(week.pointsLeftOnBench ?? 0)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Figure({
  label,
  value,
  note,
  accent,
}: {
  label: string;
  value: string;
  note: string;
  accent?: boolean;
}) {
  return (
    <div className="border border-rule bg-surface px-4 py-3">
      <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.12em] text-ink-muted">
        {label}
      </p>
      <p
        className={`mt-1 font-[family-name:var(--wire-display)] text-2xl font-extrabold tabular-nums ${
          accent ? "text-result" : "text-ink"
        }`}
      >
        {value}
      </p>
      <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.06em] text-ink-faint">
        {note}
      </p>
    </div>
  );
}
