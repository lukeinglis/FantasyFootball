import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import logger from "@/lib/logger";
import { isReviewPublished } from "@/lib/season-review-editorial";

/**
 * Season Reviews data layer.
 *
 * These datasets are hand-transcribed from Yahoo screenshots, not pulled from
 * the API: Yahoo changed its Fantasy API permissions and this league's access
 * has not been reinstated, so there is nothing to import from. Every file
 * therefore carries a `source` string saying where its numbers came from and
 * which of them were reconstructed rather than read directly. That string is
 * printed on the page; it is the only record of how much to trust a figure.
 *
 * The namespace is deliberately separate from `src/data/seasons/`. That
 * directory is read wholesale by `loadSeasonFiles()` in manager-stats, so a
 * file dropped there would immediately change every manager's personal records
 * and streaks while their season-by-season table — fed by all-time-records.json
 * — still stopped a year earlier. A season joins the canonical data in one
 * deliberate step after its playoffs finish; see scripts/promote-season.ts.
 *
 * `null` points mean no displayed score (a bye, or a player Yahoo showed blank).
 * They are not zero, and nothing in here may treat them as zero.
 */

// ── Season-wide shapes ────────────────────────────────────────────

export interface ReviewStanding {
  manager: string;
  slug: string;
  team: string;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  /** Made the playoff field. Says nothing about how the playoffs went. */
  qualified: boolean;
}

export interface ReviewMatchup {
  week: number;
  manager1: string;
  manager2: string;
  points1: number;
  points2: number;
}

export interface SeasonReview {
  season: number;
  regularSeasonWeeks: number;
  source: string;
  standings: ReviewStanding[];
  matchups: ReviewMatchup[];
}

// ── Per-manager shapes ────────────────────────────────────────────

export interface ReviewDraftPick {
  round: number;
  pick: number;
  player: string;
  position: string;
  /** Kept from the previous roster, so never an alternative pick at this slot. */
  keeper: boolean;
}

export interface ReviewRosterSpot {
  player: string;
  position: string;
  slot: string;
}

export interface ReviewTransaction {
  date: string;
  added: string | null;
  dropped: string | null;
  type: string;
}

export interface LineupPlayer {
  player: string;
  position: string;
  /**
   * NFL team abbreviation, where the capture recorded one. Two players can
   * share a name; the pair of name and team is what makes a row identifiable.
   */
  nflTeam?: string;
  /** null means no displayed score — a bye. Distinct from a scored 0. */
  points: number | null;
  slot?: string;
}

export interface WeekLineup {
  week: number;
  projected: number | null;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  injuredReserve: LineupPlayer[];
}

export interface ManagerSeason {
  season: number;
  manager: string;
  source: string;
  draft: ReviewDraftPick[];
  roster: ReviewRosterSpot[];
  transactions: ReviewTransaction[];
  lineups: WeekLineup[];
}

/** One row on the season hub: every manager, reviewed or not. */
export interface ReviewRosterEntry {
  slug: string;
  manager: string;
  team: string;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  qualified: boolean;
  /** A review page exists and is linkable. */
  hasReview: boolean;
}

// ── Loading ───────────────────────────────────────────────────────

const REVIEWS_DIR = join(process.cwd(), "src", "data", "season-reviews");

function yearDir(year: number): string {
  return join(REVIEWS_DIR, String(year));
}

/** Review years, newest first. Empty if the directory is missing. */
export function listReviewYears(): number[] {
  try {
    return readdirSync(REVIEWS_DIR)
      .filter((name) => /^\d{4}$/.test(name))
      .map(Number)
      .sort((a, b) => b - a);
  } catch {
    return [];
  }
}

export function loadSeasonReview(year: number): SeasonReview | null {
  const path = join(yearDir(year), "regular-season.json");
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as SeasonReview;
  } catch (err) {
    logger.debug({ path, err }, "no season review data for year");
    return null;
  }
}

/** Manager slugs with a transcribed detail file, in no particular order. */
export function listManagerSlugs(year: number): string[] {
  try {
    return readdirSync(join(yearDir(year), "managers"))
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.replace(/\.json$/, ""))
      .sort();
  } catch {
    return [];
  }
}

/**
 * Whether a manager has a file of his own under `managers/`.
 *
 * This asks about the capture, not about the review: most managers are built
 * from the league-wide files and have no file here at all. Use
 * `hasReviewableSeason` to decide whether a review exists or may be shown.
 */
export function hasManagerSeason(year: number, slug: string): boolean {
  if (!/^[a-z0-9-]+$/.test(slug)) return false;
  return existsSync(join(yearDir(year), "managers", `${slug}.json`));
}

export function loadManagerSeason(
  year: number,
  slug: string
): ManagerSeason | null {
  // The slug reaches here from a URL segment. Reject anything that is not a
  // plain slug rather than letting it address the filesystem.
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const path = join(yearDir(year), "managers", `${slug}.json`);
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as ManagerSeason;
  } catch (err) {
    logger.debug({ path, err }, "no manager season data");
    return null;
  }
}

// ── Player season stats ───────────────────────────────────────────

/**
 * Where a player finished the season, league-wide.
 *
 * This is the context a weekly lineup cannot supply: a manager's own totals say
 * what he scored, and only a position rank says whether the player who scored
 * it was any good. Coverage is deliberately partial — only players read off a
 * supplied screenshot appear, and a player who was not on a visible page is
 * absent rather than estimated.
 */
export interface PlayerSeasonStat {
  player: string;
  position: string;
  nflTeam: string;
  /** 1 is the best at the position, league-wide. */
  posRank: number;
  fantasyPoints: number;
  /** Manager slug holding the player, or null for a free agent. */
  rosteredBy: string | null;
}

export interface PlayerSeasonStats {
  season: number;
  /** Ranks move while a scoring period is open, so the date is part of the fact. */
  asOf: string;
  source: string;
  players: PlayerSeasonStat[];
}

export function loadPlayerSeasonStats(year: number): PlayerSeasonStats | null {
  const path = join(yearDir(year), "player-season-stats.json");
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as PlayerSeasonStats;
  } catch (err) {
    logger.debug({ path, err }, "no player season stats for year");
    return null;
  }
}

/**
 * Every player the stats file says a manager is holding.
 *
 * This is how a manager with no transcribed lineups still gets a roster: the
 * ownership column in the player list is itself a roster, so the eleven
 * managers nobody has written up yet are not blank.
 */
export function rosterFromPlayerStats(
  stats: PlayerSeasonStats | null,
  slug: string
): PlayerSeasonStat[] {
  return (stats?.players ?? []).filter((p) => p.rosteredBy === slug);
}

/** Player name to season finish, for joining against a roster or draft board. */
export function indexPlayerStats(
  stats: PlayerSeasonStats | null
): Map<string, PlayerSeasonStat> {
  return new Map((stats?.players ?? []).map((p) => [p.player, p]));
}

// ── League-wide draft and transactions ────────────────────────────

/*
 * Yahoo serves the draft board and the transaction log as one page each for
 * the whole league, not per manager. Forcing them into twelve manager files
 * would mean splitting a capture apart on the way in and stitching it back
 * together on the way out, and would lose the thing that makes a draft board
 * worth having: who else was picking around you.
 *
 * So they live league-wide, and the per-manager fields stay supported as a
 * fallback for seasons already transcribed that way.
 */

export interface LeagueDraftPick extends ReviewDraftPick {
  /** Manager slug holding the pick. */
  manager: string;
  /**
   * Position within the round, 1-12. `pick`, inherited from ReviewDraftPick,
   * is the overall number across the whole draft — the two differ from round
   * two on, and only `pick` is unique.
   */
  slot?: number;
  nflTeam?: string;
}

export interface LeagueDraft {
  season: number;
  source: string;
  rounds: number;
  picks: LeagueDraftPick[];
}

export interface LeagueTransaction extends ReviewTransaction {
  manager: string;
}

export interface LeagueTransactions {
  season: number;
  source: string;
  /**
   * Managers whose log is known to be partial, and why.
   *
   * A truncated log is not a correctness bug, but presenting it as a complete
   * move count is. Anything that displays a total for these managers should
   * say "at least", and the reconciliation check skips them rather than
   * reporting failures it already knows the cause of.
   */
  knownIncomplete?: { manager: string; reason: string }[];
  transactions: LeagueTransaction[];
}

/** Managers whose transaction log is flagged partial. */
export function incompleteTransactionLogs(
  transactions: LeagueTransactions | null
): Set<string> {
  return new Set((transactions?.knownIncomplete ?? []).map((k) => k.manager));
}

/**
 * One team's week: the ten started players in Yahoo's slot order, then the
 * bench, then injured reserve. The starters are the part that matters — they
 * sum to the team's matchup score, which is what makes the capture checkable.
 */
export interface LeagueLineup {
  week: number;
  manager: string;
  starters: LineupPlayer[];
  bench: LineupPlayer[];
  injuredReserve?: LineupPlayer[];
}

export interface LeagueLineups {
  season: number;
  regularSeasonWeeks: number;
  source: string;
  lineups: LeagueLineup[];
}

export function loadLeagueLineups(year: number): LeagueLineups | null {
  const path = join(yearDir(year), "lineups.json");
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as LeagueLineups;
  } catch (err) {
    logger.debug({ path, err }, "no league lineups for year");
    return null;
  }
}

/**
 * A manager's 14 weeks, from the league file if there is one and the
 * manager's own file otherwise.
 *
 * The league file was read off the matchup screens, which do not show a
 * team's projected total, so any `projected` a manager file recorded is
 * carried across rather than dropped.
 */
export function lineupsForManager(
  year: number,
  slug: string,
  manager?: ManagerSeason | null
): WeekLineup[] {
  const league = loadLeagueLineups(year);
  if (league) {
    const projected = new Map(
      (manager?.lineups ?? []).map((w) => [w.week, w.projected])
    );
    const mine = league.lineups
      .filter((l) => l.manager === slug)
      .sort((a, b) => a.week - b.week)
      .map((l) => ({
        week: l.week,
        projected: projected.get(l.week) ?? null,
        starters: l.starters,
        bench: l.bench,
        injuredReserve: l.injuredReserve ?? [],
      }));
    if (mine.length > 0) return mine;
  }
  return manager?.lineups ?? [];
}

export function loadLeagueDraft(year: number): LeagueDraft | null {
  const path = join(yearDir(year), "draft.json");
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as LeagueDraft;
  } catch (err) {
    logger.debug({ path, err }, "no league draft for year");
    return null;
  }
}

export function loadLeagueTransactions(year: number): LeagueTransactions | null {
  const path = join(yearDir(year), "transactions.json");
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as LeagueTransactions;
  } catch (err) {
    logger.debug({ path, err }, "no league transactions for year");
    return null;
  }
}

/**
 * A manager's draft picks, from the league board if there is one and the
 * manager's own file otherwise. Returns an empty list when neither exists —
 * callers already treat that as "no draft section".
 */
export function draftForManager(
  year: number,
  slug: string,
  manager?: ManagerSeason | null
): ReviewDraftPick[] {
  const league = loadLeagueDraft(year);
  if (league) {
    const mine = league.picks
      .filter((p) => p.manager === slug)
      .sort((a, b) => a.pick - b.pick);
    if (mine.length > 0) return mine;
  }
  return manager?.draft ?? [];
}

export function transactionsForManager(
  year: number,
  slug: string,
  manager?: ManagerSeason | null
): ReviewTransaction[] {
  const league = loadLeagueTransactions(year);
  if (league) {
    const mine = league.transactions.filter((t) => t.manager === slug);
    if (mine.length > 0) return mine;
  }
  return manager?.transactions ?? [];
}

/**
 * A manager's season, assembled from whatever has been captured.
 *
 * Nearly all of 2026 was captured league-wide — one draft board, one
 * transaction log, one set of matchup screens, one player list carrying the
 * ownership column — so eleven of the twelve managers need no file of their
 * own. This composes the same shape a per-manager file has, so everything
 * downstream works without caring which way the data arrived.
 *
 * Returns null when there are no weekly lineups. The week-by-week record is
 * the spine of a review, and without it the page is a headline over a row of
 * empty sections, which reads as a finished review of a season in which
 * nothing happened.
 */
export function buildManagerSeason(
  year: number,
  slug: string
): ManagerSeason | null {
  // The slug reaches here from a URL segment.
  if (!/^[a-z0-9-]+$/.test(slug)) return null;

  const own = loadManagerSeason(year, slug);
  const lineups = lineupsForManager(year, slug, own);
  if (lineups.length === 0) return null;

  // The ownership column in the player list is a roster, so a manager nobody
  // transcribed still has one. It carries no lineup slot — these are the
  // players he finished with, not a starting eleven — so the slot is the
  // player's own position.
  const roster: ReviewRosterSpot[] =
    own && own.roster.length > 0
      ? own.roster
      : rosterFromPlayerStats(loadPlayerSeasonStats(year), slug).map((p) => ({
          player: p.player,
          position: p.position,
          slot: p.position,
        }));

  return {
    season: year,
    manager: slug,
    source: own?.source ?? "",
    draft: draftForManager(year, slug, own),
    roster,
    transactions: transactionsForManager(year, slug, own),
    lineups,
  };
}

/**
 * Whether a manager can be reviewed: the data is captured, and his season is
 * actually over.
 *
 * A manager still alive in the playoffs has not finished, so a page headed
 * "2026 in review" would be reviewing half a season and saying nothing about
 * the half that decides it. Non-playoff managers are done the moment the
 * regular season ends, which is why they go first. Once playoffs.json lands,
 * everyone becomes reviewable at once with no further change here.
 *
 * The verdict also has to be released. This is the single gate the whole
 * section reads from — the 404, the static params, the hub's link and the
 * count on the index all come through here — so holding a review back here
 * holds it back everywhere, rather than leaving a page that is unlinked but
 * still sitting at a guessable URL.
 */
export function hasReviewableSeason(year: number, slug: string): boolean {
  if (buildManagerSeason(year, slug) === null) return false;
  if (!isReviewPublished(year, slug)) return false;
  if (existsSync(join(yearDir(year), "playoffs.json"))) return true;

  const standing = loadSeasonReview(year)?.standings.find(
    (s) => s.slug === slug
  );
  return standing ? !standing.qualified : true;
}

/** Every manager who can be reviewed for a season, sorted. */
export function reviewableManagerSlugs(year: number): string[] {
  const review = loadSeasonReview(year);
  const candidates = new Set([
    ...(review?.standings ?? []).map((s) => s.slug),
    ...listManagerSlugs(year),
  ]);
  return [...candidates]
    .filter((slug) => hasReviewableSeason(year, slug))
    .sort();
}

// ── Lookups ───────────────────────────────────────────────────────

export function getStanding(
  review: SeasonReview,
  slug: string
): ReviewStanding | null {
  return review.standings.find((s) => s.slug === slug) ?? null;
}

/**
 * Every manager in the season, worst finish first. Reviews are written in
 * reverse standings order, so that is the order the hub lists them in.
 */
export function getReviewRoster(year: number): ReviewRosterEntry[] {
  const review = loadSeasonReview(year);
  if (!review) return [];

  return [...review.standings]
    .sort((a, b) => b.rank - a.rank)
    .map((s) => ({
      slug: s.slug,
      manager: s.manager,
      team: s.team,
      rank: s.rank,
      wins: s.wins,
      losses: s.losses,
      ties: s.ties,
      pointsFor: s.pointsFor,
      qualified: s.qualified,
      hasReview: hasReviewableSeason(year, s.slug),
    }));
}

/** A manager's regular-season games, in week order. */
export function getManagerGames(
  review: SeasonReview,
  slug: string
): { week: number; points: number; opponentSlug: string; opponentPoints: number }[] {
  const games: {
    week: number;
    points: number;
    opponentSlug: string;
    opponentPoints: number;
  }[] = [];

  for (const m of review.matchups) {
    if (m.manager1 === slug) {
      games.push({
        week: m.week,
        points: m.points1,
        opponentSlug: m.manager2,
        opponentPoints: m.points2,
      });
    } else if (m.manager2 === slug) {
      games.push({
        week: m.week,
        points: m.points2,
        opponentSlug: m.manager1,
        opponentPoints: m.points1,
      });
    }
  }

  return games.sort((a, b) => a.week - b.week);
}

/**
 * Review years in which this manager has a published review, newest first.
 *
 * Deliberately the same gate the review page uses. Keying this off the
 * transcription file instead would put a "2026 Season Review" link on a
 * manager's profile pointing at a page that 404s, and would miss every manager
 * whose season was built from the league-wide captures rather than a file of
 * his own.
 */
export function findReviewYearsForManager(slug: string): number[] {
  return listReviewYears().filter((year) => hasReviewableSeason(year, slug));
}
