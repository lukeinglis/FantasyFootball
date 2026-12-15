import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import Container from "@/components/Container";
import SectionHeading from "@/components/SectionHeading";
import SourceNote from "@/components/reviews/SourceNote";
import { formatPoints } from "@/lib/format";
import { computeAllSeasonMetrics } from "@/lib/season-metrics";
import type { SeasonMetrics } from "@/lib/season-metrics";
import {
  getReviewRoster,
  listReviewYears,
  loadSeasonReview,
} from "@/lib/season-review";
import type { ReviewRosterEntry } from "@/lib/season-review";

export function generateStaticParams() {
  return listReviewYears().map((year) => ({ year: String(year) }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ year: string }>;
}): Promise<Metadata> {
  const { year } = await params;
  return {
    title: `${year} Season Review`,
    description: `The ${year} season in Greybushes & Chili Dogs, manager by manager.`,
  };
}

export default async function SeasonReviewHubPage({
  params,
}: {
  params: Promise<{ year: string }>;
}) {
  const { year: yearParam } = await params;
  const year = Number(yearParam);
  const review = Number.isInteger(year) ? loadSeasonReview(year) : null;
  if (!review) notFound();

  const roster = getReviewRoster(year);
  const metrics = computeAllSeasonMetrics(review);

  const eliminated = roster.filter((r) => !r.qualified);
  const stillPlaying = roster.filter((r) => r.qualified);

  return (
    <>
      <PageHeader
        eyebrow={`Season Review · ${year}`}
        title={`${year} in Review`}
        subtitle={`${review.regularSeasonWeeks} weeks, ${review.matchups.length} matchups and twelve verdicts. Reviews run in reverse standings order, so the worst season goes first.`}
      >
        <Link
          href="/reviews"
          className="border border-rule px-3 py-1.5 text-xs text-ink-soft hover:bg-paper"
        >
          All seasons
        </Link>
      </PageHeader>

      <Container className="space-y-10">
        <section>
          <SectionHeading
            title="The reviews"
            note="Non-playoff managers, worst finish first"
          />
          <ul className="space-y-2">
            {eliminated.map((entry) => (
              <ManagerRow key={entry.slug} entry={entry} year={year} />
            ))}
          </ul>
        </section>

        {stillPlaying.length > 0 && (
          <section>
            <SectionHeading
              title="Still playing"
              note="Reviews follow once the postseason is settled"
            />
            <ul className="space-y-2">
              {stillPlaying.map((entry) => (
                <ManagerRow key={entry.slug} entry={entry} year={year} />
              ))}
            </ul>
          </section>
        )}

        <section>
          <SectionHeading
            title="What the schedule did"
            note="All-play record against the whole league, every week"
          />
          <LuckTable metrics={metrics} />
        </section>

        <SourceNote sources={[review.source]} />
      </Container>
    </>
  );
}

function ManagerRow({
  entry,
  year,
}: {
  entry: ReviewRosterEntry;
  year: number;
}) {
  const record = `${entry.wins}–${entry.losses}${entry.ties > 0 ? `–${entry.ties}` : ""}`;

  const body = (
    <>
      <span className="w-8 shrink-0 font-[family-name:var(--wire-display)] text-[20px] font-extrabold tabular-nums text-ink-faint">
        {entry.rank}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-[family-name:var(--wire-display)] text-[18px] font-extrabold uppercase tracking-[0.01em] text-ink">
          {entry.manager}
        </span>
        <span className="block truncate font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
          {entry.team}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-[family-name:var(--wire-display)] text-[16px] font-bold tabular-nums text-ink">
          {record}
        </span>
        <span className="block font-[family-name:var(--wire-mono)] text-[10px] tabular-nums text-ink-muted">
          {formatPoints(entry.pointsFor)}
        </span>
      </span>
    </>
  );

  if (!entry.hasReview) {
    return (
      <li className="flex items-center gap-3 border border-rule bg-paper px-4 py-3 opacity-75">
        {body}
        <span className="ml-2 shrink-0 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-faint">
          Review pending
        </span>
      </li>
    );
  }

  return (
    <li>
      <Link
        href={`/reviews/${year}/${entry.slug}`}
        className="flex items-center gap-3 border border-rule bg-surface px-4 py-3 transition-colors hover:border-ink"
      >
        {body}
        <span className="ml-2 shrink-0 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-result">
          Read &rarr;
        </span>
      </Link>
    </li>
  );
}

/**
 * The league sorted by how much the schedule moved it. A manager whose actual
 * wins sit well below his expected wins played a harder draw than the table
 * admits, which is the single most requested statistic in any league that has
 * ever had a group chat.
 */
function LuckTable({ metrics }: { metrics: SeasonMetrics[] }) {
  return (
    <div className="overflow-hidden border border-rule bg-surface">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">
          Actual record against the record the weekly scores earned
        </caption>
        <thead>
          <tr className="border-b-2 border-ink">
            <th scope="col" className="px-3 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              #
            </th>
            <th scope="col" className="px-2 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Manager
            </th>
            <th scope="col" className="px-2 py-2 text-center font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Record
            </th>
            <th scope="col" className="hidden px-2 py-2 text-center font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted sm:table-cell">
              All-play
            </th>
            <th scope="col" className="px-2 py-2 text-right font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Exp. W
            </th>
            <th scope="col" className="px-3 py-2 text-right font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Luck
            </th>
          </tr>
        </thead>
        <tbody>
          {[...metrics]
            .sort((a, b) => a.luck - b.luck)
            .map((m) => (
              <tr key={m.slug} className="border-b border-rule last:border-b-0">
                <td className="px-3 py-2 font-[family-name:var(--wire-mono)] text-[11px] tabular-nums text-ink-faint">
                  {m.rank}
                </td>
                <td className="px-2 py-2 text-[14px] text-ink">{m.manager}</td>
                <td className="px-2 py-2 text-center text-[14px] tabular-nums text-ink">
                  {m.wins}&ndash;{m.losses}
                  {m.ties > 0 ? `–${m.ties}` : ""}
                </td>
                <td className="hidden px-2 py-2 text-center text-[13px] tabular-nums text-ink-muted sm:table-cell">
                  {m.allPlay.wins}&ndash;{m.allPlay.losses}
                </td>
                <td className="px-2 py-2 text-right text-[14px] tabular-nums text-ink-soft">
                  {formatPoints(m.expectedWins)}
                </td>
                <td
                  className={`px-3 py-2 text-right text-[14px] font-semibold tabular-nums ${
                    m.luck > 0 ? "text-money" : m.luck < 0 ? "text-result" : "text-ink-muted"
                  }`}
                >
                  {m.luck > 0 ? "+" : ""}
                  {formatPoints(m.luck)}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      <p className="border-t border-rule px-3 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
        Expected wins = all-play win equivalents ÷ weekly opponents. Luck = actual wins − expected. Most unlucky first.
      </p>
    </div>
  );
}
