import type { SeasonBreakdown } from "@/lib/manager-stats";
import { formatPoints } from "@/lib/format";

export interface CurrentSeasonRow {
  year: number;
  teamName: string;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  rank: number;
  /** What is known about the postseason, which may be nothing yet. */
  note: string;
}

/**
 * Where this season sits in a career.
 *
 * The season under review is appended rather than merged into the historical
 * table, and marked. Its playoff outcome is frequently not known yet, and the
 * regular-season finish is a different fact from how the postseason went — the
 * two are kept apart rather than collapsed into one "result" column that would
 * have to guess.
 */
export default function CareerContext({
  history,
  current,
}: {
  history: SeasonBreakdown[];
  current: CurrentSeasonRow;
}) {
  const past = history.filter((s) => s.year !== current.year);

  return (
    <div className="overflow-hidden border border-rule bg-surface">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">
          Season by season, with the season under review marked. Reg. rank is
          where the manager finished the regular season; Finish is where the
          season actually ended, after the playoffs.
        </caption>
        <thead>
          <tr className="border-b-2 border-ink">
            <Th>Year</Th>
            <Th hideOnMobile>Team</Th>
            <Th align="center">Record</Th>
            <Th align="center">Reg. rank</Th>
            <Th align="right" hideOnMobile>
              Points for
            </Th>
            <Th align="right">Finish</Th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-rule bg-paper">
            <Td>
              <strong className="font-[family-name:var(--wire-display)] font-extrabold text-result">
                {current.year}
              </strong>
            </Td>
            <Td hideOnMobile>{current.teamName}</Td>
            <Td align="center" numeric>
              {current.wins}&ndash;{current.losses}
              {current.ties > 0 ? `–${current.ties}` : ""}
            </Td>
            <Td align="center" numeric>
              {current.rank}
            </Td>
            <Td align="right" numeric hideOnMobile>
              {formatPoints(current.pointsFor)}
            </Td>
            <Td align="right">
              <span className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.08em] text-ink-muted">
                {current.note}
              </span>
            </Td>
          </tr>

          {past.map((s) => (
            <tr key={s.year} className="border-b border-rule last:border-b-0">
              <Td>
                <span className="font-[family-name:var(--wire-mono)] text-[12px] tabular-nums text-ink-soft">
                  {s.year}
                </span>
              </Td>
              <Td hideOnMobile>
                <span className="text-ink-soft">{s.teamName}</span>
              </Td>
              <Td align="center" numeric>
                {s.wins}&ndash;{s.losses}
                {s.ties > 0 ? `–${s.ties}` : ""}
              </Td>
              <Td align="center" numeric>
                {s.rank}
              </Td>
              <Td align="right" numeric hideOnMobile>
                {formatPoints(s.pointsFor)}
              </Td>
              <Td align="right">
                <span
                  className={`font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.08em] ${
                    s.playoffResult === "Champion"
                      ? "text-record"
                      : s.playoffResult === "Did not qualify"
                        ? "text-ink-faint"
                        : "text-ink-muted"
                  }`}
                >
                  {s.playoffResult}
                </span>
              </Td>
            </tr>
          ))}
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
      className={`px-3 py-2 font-[family-name:var(--wire-mono)] text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-muted ${
        align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left"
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
      className={`px-3 py-2 text-[14px] text-ink ${
        align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left"
      } ${numeric ? "tabular-nums" : ""} ${hideOnMobile ? "hidden sm:table-cell" : ""}`}
    >
      {children}
    </td>
  );
}
