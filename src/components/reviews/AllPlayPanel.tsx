import type { SeasonMetrics } from "@/lib/season-metrics";
import { formatPoints } from "@/lib/format";

/**
 * All-play and schedule luck.
 *
 * All-play asks what the record would have been if every manager had played
 * every other manager every week. It is the closest thing the league has to a
 * record with the schedule taken out, and it is the only honest way to answer
 * "was I robbed?" — so the answer is printed in a sentence rather than left for
 * the reader to infer from a signed number they have never seen before.
 */
export default function AllPlayPanel({ metrics }: { metrics: SeasonMetrics }) {
  const { allPlay, expectedWins, luck, wins, losses } = metrics;
  const games = allPlay.wins + allPlay.losses + allPlay.ties;

  const verdict =
    luck >= 1
      ? `The schedule was kind: ${formatPoints(Math.abs(luck))} wins kinder than the scores deserved.`
      : luck <= -1
        ? `The schedule was cruel: ${formatPoints(Math.abs(luck))} wins worse than the scores deserved.`
        : "The schedule was close to fair. This record is roughly the one these scores earned.";

  return (
    <div className="border border-rule bg-surface">
      <div className="grid grid-cols-2 divide-rule border-b border-rule sm:grid-cols-4 sm:divide-x">
        <Figure
          label="All-play"
          value={`${allPlay.wins}–${allPlay.losses}${allPlay.ties > 0 ? `–${allPlay.ties}` : ""}`}
          note={`of ${games} games`}
        />
        <Figure label="Expected wins" value={formatPoints(expectedWins)} note="from all-play" />
        <Figure label="Actual wins" value={String(wins)} note={`${wins}–${losses}`} />
        <Figure
          label="Schedule luck"
          value={`${luck > 0 ? "+" : ""}${formatPoints(luck)}`}
          note="actual minus expected"
          accent
        />
      </div>

      <p className="px-4 py-3 font-[family-name:var(--wire-body)] text-[15px] leading-[1.55] text-ink-soft">
        {verdict}
      </p>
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
    <div className="border-b border-rule px-4 py-3 last:border-b-0 sm:border-b-0">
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
