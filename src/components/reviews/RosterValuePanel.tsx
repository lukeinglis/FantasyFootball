import type { RosterValue, RosterValueRow } from "@/lib/season-metrics";
import { POS_COLORS } from "@/lib/positions";

/**
 * What the roster was actually worth, by league-wide position rank.
 *
 * A manager's own point totals cannot answer "was this a good team?" — only
 * the rank can. It is also the section that explains an unreachable optimal
 * lineup: a roster with no startable talent loses games the bench was never
 * going to save, and saying so here is fairer than implying the lineup card
 * was at fault.
 *
 * Coverage is partial by design. A player with no supplied finish shows a dash
 * rather than a zero, and the panel says how many of the roster it could
 * actually price.
 */
export default function RosterValuePanel({
  value,
  asOf,
}: {
  value: RosterValue;
  asOf?: string;
}) {
  return (
    <div className="border border-rule bg-surface">
      <div className="grid grid-cols-2 border-b border-rule sm:grid-cols-3">
        <div className="border-b border-r border-rule px-4 py-3 sm:border-b-0">
          <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.12em] text-ink-muted">
            Top-12 finishes
          </p>
          <p className="mt-1 font-[family-name:var(--wire-display)] text-2xl font-extrabold tabular-nums text-result">
            {value.startable.length}
          </p>
          <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.06em] text-ink-faint">
            {value.startable.length > 0
              ? value.startable
                  .map((r) => `${r.position}${r.posRank}`)
                  .join(" · ")
              : "none"}
          </p>
        </div>
        <div className="border-b border-rule px-4 py-3 sm:border-b-0 sm:border-r">
          <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.12em] text-ink-muted">
            Best at RB / WR / TE
          </p>
          <p className="mt-1 font-[family-name:var(--wire-display)] text-2xl font-extrabold tabular-nums text-ink">
            {value.bestSkill.length > 0
              ? value.bestSkill
                  .map((r) => `${r.position}${r.posRank}`)
                  .join(" · ")
              : "—"}
          </p>
          <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.06em] text-ink-faint">
            ranks do not compare across positions
          </p>
        </div>
        <div className="col-span-2 px-4 py-3 sm:col-span-1">
          <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.12em] text-ink-muted">
            Top scorer outside QB/K/DEF
          </p>
          <p className="mt-1 font-[family-name:var(--wire-display)] text-2xl font-extrabold tabular-nums text-ink">
            {value.topScoringSkill?.fantasyPoints?.toFixed(1) ?? "—"}
          </p>
          <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.06em] text-ink-faint">
            {value.topScoringSkill
              ? `${value.topScoringSkill.player} · ${value.known}/${value.total} priced`
              : `${value.known}/${value.total} priced`}
            {asOf && <span className="whitespace-nowrap"> · as of {asOf}</span>}
          </p>
        </div>
      </div>

      <ul className="divide-y divide-rule">
        {value.byPosition.map((group) => (
          <li key={group.position} className="px-4 py-3">
            <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              {group.position}
            </p>
            <ul className="mt-1.5 space-y-1">
              {group.rows.map((row) => (
                <PlayerLine key={row.player} row={row} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PlayerLine({ row }: { row: RosterValueRow }) {
  return (
    <li className="flex items-baseline gap-2 text-[14px]">
      <span
        className={`inline-block w-12 shrink-0 border px-1 py-0.5 text-center font-[family-name:var(--wire-mono)] text-[9px] uppercase tracking-[0.04em] ${
          POS_COLORS[row.position] ?? "border-rule bg-paper text-ink-soft"
        }`}
      >
        {row.slot}
      </span>
      <span className="min-w-0 flex-1 truncate text-ink">{row.player}</span>
      <span className="shrink-0 tabular-nums">
        {row.posRank != null ? (
          <span className="font-semibold text-ink">
            {row.position}
            {row.posRank}
          </span>
        ) : (
          <span className="text-ink-faint">&mdash;</span>
        )}
      </span>
      <span className="w-16 shrink-0 text-right font-[family-name:var(--wire-mono)] text-[11px] tabular-nums text-ink-muted">
        {row.fantasyPoints != null ? row.fantasyPoints.toFixed(1) : ""}
      </span>
    </li>
  );
}
