import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MDXRemote } from "next-mdx-remote/rsc";
import remarkGfm from "remark-gfm";

import PageHeader from "@/components/PageHeader";
import Container from "@/components/Container";
import SectionHeading from "@/components/SectionHeading";
import StatStrip from "@/components/reviews/StatStrip";
import ScoreChart from "@/components/reviews/ScoreChart";
import WeeklyLedger from "@/components/reviews/WeeklyLedger";
import AllPlayPanel from "@/components/reviews/AllPlayPanel";
import LineupPanel from "@/components/reviews/LineupPanel";
import DraftPanel from "@/components/reviews/DraftPanel";
import TurnoverPanel from "@/components/reviews/TurnoverPanel";
import RosterValuePanel from "@/components/reviews/RosterValuePanel";
import CareerContext from "@/components/reviews/CareerContext";

import { formatPoints } from "@/lib/format";
import { getManagerSeasonBreakdowns } from "@/lib/manager-stats";
import { getReviewEditorial } from "@/lib/season-review-editorial";
import { gradeManagerDraft, gradeManagerMoves } from "@/lib/review-grades";
import {
  analyzeLineups,
  computeDraftRetention,
  computeRosterValue,
  computeSeasonMetrics,
  computeTurnover,
} from "@/lib/season-metrics";
import {
  buildManagerSeason,
  getStanding,
  hasReviewableSeason,
  indexPlayerStats,
  listReviewYears,
  loadLeagueDraft,
  loadLeagueLineups,
  loadLeagueTransactions,
  loadPlayerSeasonStats,
  loadSeasonReview,
  reviewableManagerSlugs,
} from "@/lib/season-review";

/**
 * A single manager's season.
 *
 * Only managers with enough captured data get a page. Most of that data is
 * league-wide — one draft board, one transaction log, one set of matchup
 * screens — so a manager needs no file of his own, but he does need the weeks.
 * Without them the page 404s rather than rendering a shell of empty sections,
 * because a page that exists and says nothing reads as a finished review of a
 * season in which nothing happened.
 */
export function generateStaticParams() {
  return listReviewYears().flatMap((year) =>
    reviewableManagerSlugs(year).map((manager) => ({
      year: String(year),
      manager,
    }))
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ year: string; manager: string }>;
}): Promise<Metadata> {
  const { year, manager } = await params;
  const review = loadSeasonReview(Number(year));
  const standing = review ? getStanding(review, manager) : null;
  const editorial = getReviewEditorial(Number(year), manager);

  // A manager in the standings whose review has not been written yet still
  // 404s, so the title has to 404 with it. Naming the page after a review that
  // does not exist puts "Austin's 2026 Season" in the tab and in a shared link
  // above a not-found page.
  if (!standing || !hasReviewableSeason(Number(year), manager)) {
    return { title: "Review not found" };
  }

  const title = editorial?.headline ?? `${standing.manager}'s ${year} Season`;
  const description =
    editorial?.standfirst ??
    `${standing.manager} finished ${standing.wins}-${standing.losses} and ${ordinal(standing.rank)} in ${year}.`;

  return {
    title,
    description,
    openGraph: { title, description, type: "article" },
  };
}

function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export default async function ManagerReviewPage({
  params,
}: {
  params: Promise<{ year: string; manager: string }>;
}) {
  const { year: yearParam, manager: slug } = await params;
  const year = Number(yearParam);

  const review = Number.isInteger(year) ? loadSeasonReview(year) : null;
  const managerSeason = review ? buildManagerSeason(year, slug) : null;
  const metrics = review ? computeSeasonMetrics(review, slug) : null;
  const standing = review ? getStanding(review, slug) : null;

  // The data guard is not the release guard. Every manager in the league has
  // lineups, finishes and a standings row, so these four are non-null for all
  // twelve of them — including the six still playing and any whose verdict is
  // written but not yet out. Without hasReviewableSeason the page renders in
  // full at a guessable URL while the hub still says "review pending" and the
  // tab title says "Review not found": unlinked, uncounted and completely
  // readable. It is the same gate the hub and generateMetadata use.
  if (
    !review ||
    !managerSeason ||
    !metrics ||
    !standing ||
    !hasReviewableSeason(year, slug)
  ) {
    notFound();
  }

  const lineups = analyzeLineups(
    managerSeason,
    metrics.weeks.map((w) => ({
      week: w.week,
      opponentPoints: w.opponentPoints,
    }))
  );
  // Season finishes are optional and partial: a season with none still renders,
  // and a player missing from the supplied data reports no finish rather than a
  // bad one.
  const playerStats = loadPlayerSeasonStats(year);
  const statsByPlayer = indexPlayerStats(playerStats);

  const retention = computeDraftRetention(managerSeason, statsByPlayer);
  const rosterValue =
    statsByPlayer.size > 0
      ? computeRosterValue(managerSeason, statsByPlayer, review.standings.length)
      : null;
  const turnover = computeTurnover(managerSeason);

  // Six of the twelve transaction logs are known to be short — an uncaptured
  // second page, a row behind an advert. Those managers' counts are shown as
  // floors with the reason attached, never as totals.
  const leagueTx = loadLeagueTransactions(year);

  // Grading needs the whole league, not this manager: a move is only worth
  // what the player went on to do, and he may have done it for somebody else.
  const moveGrades = gradeManagerMoves(slug, loadLeagueLineups(year), leagueTx);
  const pickGrades = gradeManagerDraft(slug, loadLeagueDraft(year), playerStats);
  const partialLog = (leagueTx?.knownIncomplete ?? []).find(
    (k) => k.manager === slug
  );
  const editorial = getReviewEditorial(year, slug);

  const opponentNames: Record<string, string> = Object.fromEntries(
    review.standings.map((s) => [s.slug, s.manager])
  );

  const careerHistory = getManagerSeasonBreakdowns(slug);

  const weekLabel = (week: number) => {
    const line = metrics.weeks.find((w) => w.week === week);
    if (!line) return "";
    return `${line.result} ${formatPoints(line.points)}–${formatPoints(line.opponentPoints)} v ${opponentNames[line.opponentSlug] ?? line.opponentSlug}`;
  };

  return (
    <>
      <PageHeader
        eyebrow={`${year} Season Review · Finished ${ordinal(standing.rank)}`}
        title={editorial?.headline ?? `${standing.manager}'s ${year}`}
        subtitle={
          editorial?.standfirst ??
          `${standing.team} finished ${standing.wins}-${standing.losses}, ${ordinal(standing.rank)} of ${review.standings.length}.`
        }
      >
        <Link
          href={`/reviews/${year}`}
          className="border border-rule px-3 py-1.5 text-xs text-ink-soft hover:bg-paper"
        >
          All {year} reviews
        </Link>
      </PageHeader>

      <Container className="space-y-10">
        {/* 1 — The season in counts */}
        <section>
          <StatStrip
            stats={[
              {
                label: "Record",
                value: `${metrics.wins}–${metrics.losses}${metrics.ties > 0 ? `–${metrics.ties}` : ""}`,
                note: `${ordinal(metrics.rank)} of ${review.standings.length}`,
                accent: true,
              },
              {
                label: "Points for",
                value: formatPoints(metrics.pointsFor),
                note: `${ordinal(metrics.pointsForRank)} of ${review.standings.length}`,
              },
              {
                label: "Points against",
                value: formatPoints(metrics.pointsAgainst),
                note: `${ordinal(metrics.pointsAgainstRank)} most`,
              },
              {
                label: "Expected wins",
                value: formatPoints(metrics.expectedWins),
                note: `luck ${metrics.luck > 0 ? "+" : ""}${formatPoints(metrics.luck)}`,
              },
              {
                label: "Avg week rank",
                value: formatPoints(metrics.averageWeeklyRank),
                note: `of ${review.standings.length}`,
              },
              {
                label: "Lineup eff.",
                value:
                  lineups.efficiency != null
                    ? `${Math.round(lineups.efficiency * 100)}%`
                    : "—",
                note:
                  lineups.totalPointsLeftOnBench != null
                    ? `${formatPoints(lineups.totalPointsLeftOnBench)} left`
                    : undefined,
              },
            ]}
          />

          {editorial?.verdict && (
            <blockquote className="mt-6 border-l-2 border-result pl-4">
              <p className="font-[family-name:var(--wire-body)] text-[20px] italic leading-[1.4] text-ink">
                {editorial.verdict}
              </p>
            </blockquote>
          )}
        </section>

        {/* 2 — Week by week */}
        <section>
          <SectionHeading
            id="weeks"
            title="The season, week by week"
            note={`${metrics.weeks.length} weeks against the league median`}
          />
          <div className="space-y-4">
            <ScoreChart weeks={metrics.weeks} />
            <WeeklyLedger
              weeks={metrics.weeks}
              lineups={lineups.weeks}
              opponentNames={opponentNames}
            />
          </div>
        </section>

        {/* 3 — All-play and luck */}
        <section>
          <SectionHeading
            id="all-play"
            title="Was he robbed?"
            note="The record with the schedule taken out"
          />
          <AllPlayPanel metrics={metrics} />
        </section>

        {/* 4 — The draft */}
        {retention && (
          <section>
            <SectionHeading
              id="draft"
              title="The draft"
              note="Picks, keepers and what is still on the roster"
            />
            <DraftPanel retention={retention} grades={pickGrades} />
          </section>
        )}

        {/* 5 — What the roster was worth */}
        {rosterValue && (
          <section>
            <SectionHeading
              id="roster"
              title="What the roster was worth"
              note="Where each player finished at his position, league-wide"
            />
            <RosterValuePanel value={rosterValue} asOf={playerStats?.asOf} />
          </section>
        )}

        {/* 6 — Roster turnover */}
        {managerSeason.transactions.length > 0 && (
          <section>
            <SectionHeading
              id="turnover"
              title="Roster turnover"
              note="Every move in the visible log"
            />
            <TurnoverPanel
              turnover={turnover}
              transactions={managerSeason.transactions}
              grades={moveGrades}
              incomplete={partialLog?.reason}
            />
          </section>
        )}

        {/* 7 — Lineup decisions */}
        <section>
          <SectionHeading
            id="lineups"
            title="The lineup card"
            note="Hindsight, clearly labelled as hindsight"
          />
          <LineupPanel lineups={lineups} weekLabel={weekLabel} />
        </section>

        {/* 8 — Career context */}
        {careerHistory.length > 0 && (
          <section>
            <SectionHeading
              id="career"
              title="Where this sits in a career"
              note={`${careerHistory.length + 1} seasons on record`}
            />
            <CareerContext
              history={careerHistory}
              current={{
                year,
                teamName: standing.team,
                wins: standing.wins,
                losses: standing.losses,
                ties: standing.ties,
                pointsFor: standing.pointsFor,
                pointsAgainst: standing.pointsAgainst,
                rank: standing.rank,
                note: standing.qualified
                  ? "Playoffs pending"
                  : "Did not qualify",
              }}
            />
          </section>
        )}

        {/* 9 — The verdict */}
        {editorial && (
          <section>
            <SectionHeading
              id="verdict"
              title="The verdict"
              note={
                [editorial.author, editorial.date].filter(Boolean).join(" · ") ||
                undefined
              }
            />
            <article className="prose prose-league max-w-3xl">
              <MDXRemote
                source={editorial.content}
                options={{
                  mdxOptions: { remarkPlugins: [remarkGfm] },
                  parseFrontmatter: false,
                }}
              />
            </article>
          </section>
        )}

      </Container>
    </>
  );
}
