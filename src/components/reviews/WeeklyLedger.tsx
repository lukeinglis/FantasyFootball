import type { WeeklyLine, WeekLineupAnalysis } from "@/lib/season-metrics";
import { formatPoints } from "@/lib/format";

/**
 * The season week by week.
 *
 * A score on its own does not say whether it was good, so every row carries
 * what the rest of the league did that week: the rank out of twelve and the
 * all-play record. Those two columns are the difference between "he scored 132
 * and won" and "he scored the eleventh-best total in the league and won
 * anyway".
 *
 * Narrow screens drop margin, optimal and efficiency rather than scrolling
 * sideways; the lineup section below reports all three at season length.
 */

function resultClass(result: "W" | "L" | "T"): string {
  if (result === "W") return "text-money";
  if (result === "L") return "text-result";
  return "text-ink-muted";
}

export default function WeeklyLedger({
  weeks,
  lineups,
  opponentNames,
}: {
  weeks: WeeklyLine[];
  lineups?: WeekLineupAnalysis[];
  opponentNames: Record<string, string>;
}) {
  const lineupByWeek = new Map(
    (lineups ?? []).map((l) => [l.week, l] as const)
  );

  return (
    <div className="overflow-hidden border border-rule bg-surface">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">
          Weekly results, with the league context for each score
        </caption>
        <thead>
          <tr className="border-b-2 border-ink">
            <Th>Wk</Th>
            <Th>Opponent</Th>
            <Th align="right">Score</Th>
            <Th align="right">Against</Th>
            <Th align="center">Res</Th>
            <Th align="right" hideOnMobile>
              Margin
            </Th>
            <Th align="center">Rank</Th>
            <Th align="center" hideOnMobile>
              All-play
            </Th>
            <Th align="right" hideOnMobile>
              Optimal
            </Th>
            <Th align="right" hideOnMobile>
              Eff
            </Th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => {
            const lineup = lineupByWeek.get(w.week);
            return (
              <tr key={w.week} className="border-b border-rule last:border-b-0">
                <Td>
                  <span className="font-[family-name:var(--wire-mono)] text-[11px] text-ink-muted">
                    {w.week}
                  </span>
                </Td>
                <Td>{opponentNames[w.opponentSlug] ?? w.opponentSlug}</Td>
                <Td align="right" numeric>
                  {formatPoints(w.points)}
                </Td>
                <Td align="right" numeric>
                  <span className="text-ink-muted">
                    {formatPoints(w.opponentPoints)}
                  </span>
                </Td>
                <Td align="center">
                  <span
                    className={`font-[family-name:var(--wire-display)] font-extrabold ${resultClass(
                      w.result
                    )}`}
                  >
                    {w.result}
                  </span>
                </Td>
                <Td align="right" numeric hideOnMobile>
                  <span className={w.margin >= 0 ? "text-money" : "text-result"}>
                    {w.margin > 0 ? "+" : ""}
                    {formatPoints(w.margin)}
                  </span>
                </Td>
                <Td align="center" numeric>
                  {w.leagueRank}
                  <span className="text-ink-faint">/{w.allPlay.wins + w.allPlay.losses + w.allPlay.ties + 1}</span>
                </Td>
                <Td align="center" numeric hideOnMobile>
                  <span className="text-ink-muted">
                    {w.allPlay.wins}&ndash;{w.allPlay.losses}
                    {w.allPlay.ties > 0 ? `–${w.allPlay.ties}` : ""}
                  </span>
                </Td>
                <Td align="right" numeric hideOnMobile>
                  {lineup?.optimal != null ? formatPoints(lineup.optimal) : "—"}
                </Td>
                <Td align="right" numeric hideOnMobile>
                  {lineup?.efficiency != null
                    ? `${Math.round(lineup.efficiency * 100)}%`
                    : "—"}
                </Td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Th({
  children,
  align = "left",
  hideOnMobile,
}: {
  children: React.ReactNode;
  align?: "left" | "right" | "center";
  hideOnMobile?: boolean;
}) {
  return (
    <th
      scope="col"
      className={`px-2 py-2 font-[family-name:var(--wire-mono)] text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-muted sm:px-3 ${
        align === "right"
          ? "text-right"
          : align === "center"
            ? "text-center"
            : "text-left"
      } ${hideOnMobile ? "hidden sm:table-cell" : ""}`}
    >
      {children}
    </th>
  );
}

function Td({
  children,
  align = "left",
  numeric,
  hideOnMobile,
}: {
  children: React.ReactNode;
  align?: "left" | "right" | "center";
  numeric?: boolean;
  hideOnMobile?: boolean;
}) {
  return (
    <td
      className={`px-2 py-2 text-[13px] text-ink sm:px-3 sm:text-[14px] ${
        align === "right"
          ? "text-right"
          : align === "center"
            ? "text-center"
            : "text-left"
      } ${numeric ? "tabular-nums" : ""} ${hideOnMobile ? "hidden sm:table-cell" : ""}`}
    >
      {children}
    </td>
  );
}
