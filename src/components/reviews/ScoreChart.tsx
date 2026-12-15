import type { WeeklyLine } from "@/lib/season-metrics";
import { formatPoints } from "@/lib/format";

/**
 * Weekly scores against the league median.
 *
 * Hand-rolled bars rather than a charting dependency: the site has none and
 * this needs no axes, no tooltips and no interaction. The tick on each bar is
 * that week's league median, which is the whole point of the picture — a bar
 * that falls short of its own tick is a week the manager lost to the room, not
 * just to his opponent.
 */
export default function ScoreChart({ weeks }: { weeks: WeeklyLine[] }) {
  if (weeks.length === 0) return null;

  const ceiling = Math.max(
    ...weeks.map((w) => Math.max(w.points, w.leagueMedian, w.opponentPoints))
  );
  const scale = (value: number) => `${Math.max(0, (value / ceiling) * 100)}%`;

  return (
    <div className="border border-rule bg-surface p-4">
      <ul className="space-y-1.5">
        {weeks.map((w) => {
          const beatMedian = w.points >= w.leagueMedian;
          return (
            <li key={w.week} className="flex items-center gap-2">
              <span className="w-7 shrink-0 text-right font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.08em] text-ink-muted">
                {w.week}
              </span>

              <span className="relative block h-5 flex-1 bg-paper">
                <span
                  className={`absolute inset-y-0 left-0 ${
                    w.result === "W" ? "bg-money" : "bg-ink-muted"
                  }`}
                  style={{ width: scale(w.points) }}
                />
                {/* The league median for that week. */}
                <span
                  className="absolute inset-y-0 w-[2px] bg-ink"
                  style={{ left: scale(w.leagueMedian) }}
                  aria-hidden
                />
              </span>

              <span className="w-16 shrink-0 text-right font-[family-name:var(--wire-mono)] text-[11px] tabular-nums text-ink">
                {formatPoints(w.points)}
              </span>
              <span
                className={`hidden w-14 shrink-0 text-right font-[family-name:var(--wire-mono)] text-[10px] tabular-nums sm:block ${
                  beatMedian ? "text-money" : "text-result"
                }`}
              >
                {w.points >= w.leagueMedian ? "+" : ""}
                {formatPoints(Math.round((w.points - w.leagueMedian) * 100) / 100)}
              </span>
            </li>
          );
        })}
      </ul>

      <p className="mt-3 border-t border-rule pt-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
        Bar: points scored &middot; Tick: that week&rsquo;s league median &middot; Green: a win
      </p>
    </div>
  );
}
