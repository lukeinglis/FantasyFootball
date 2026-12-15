import type {
  LineupPlayer,
  ManagerSeason,
  PlayerSeasonStat,
  SeasonReview,
  WeekLineup,
} from "@/lib/season-review";

/**
 * Advanced season metrics.
 *
 * Pure functions over loaded review data: no filesystem, no React, no rounding
 * except where a ratio is reported. Everything here is tested in
 * season-metrics.test.ts, because these are the numbers the editorial copy
 * leans on and a quietly wrong one would be repeated as fact.
 *
 * Two rules run through the whole module:
 *
 *   1. A `null` score is an absence, not a zero. A player on a bye did not
 *      score nothing; Yahoo displayed nothing. Such a player is excluded from
 *      the optimal-lineup pool rather than valued at 0, which would make him
 *      look like a legitimately startable option.
 *   2. A metric whose inputs are missing returns null, never a substitute. A
 *      manager with no transcribed lineups has no lineup efficiency; he does
 *      not have an efficiency of zero.
 */

// ── Roster shape ──────────────────────────────────────────────────

/**
 * Starting requirements, 2026: 1 QB, 2 RB, 3 WR, 1 TE, 1 RB/WR/TE flex, 1 K,
 * 1 DEF. Passed as an argument rather than read as a constant so a season with
 * different settings supplies its own shape instead of being scored against
 * this one.
 */
export interface RosterShape {
  base: { position: string; count: number }[];
  flex: { positions: string[]; count: number };
}

export const ROSTER_SHAPE_2026: RosterShape = {
  base: [
    { position: "QB", count: 1 },
    { position: "RB", count: 2 },
    { position: "WR", count: 3 },
    { position: "TE", count: 1 },
    { position: "K", count: 1 },
    { position: "DEF", count: 1 },
  ],
  flex: { positions: ["RB", "WR", "TE"], count: 1 },
};

/** Yahoo writes multi-eligibility as "WR,RB". The first listed is the slot. */
function normalizePosition(raw: string): string {
  if (!raw) return "";
  return raw.split(",")[0].trim().toUpperCase();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ── Season-wide metrics ───────────────────────────────────────────

export interface AllPlayRecord {
  wins: number;
  losses: number;
  ties: number;
  /** Wins plus half a win for each tie. */
  winEquivalents: number;
}

export interface WeeklyLine {
  week: number;
  points: number;
  opponentSlug: string;
  opponentPoints: number;
  result: "W" | "L" | "T";
  margin: number;
  /** 1 is the week's highest score. Equal scores share a rank. */
  leagueRank: number;
  leagueHigh: number;
  leagueLow: number;
  leagueMedian: number;
  allPlay: AllPlayRecord;
}

export interface SeasonMetrics {
  slug: string;
  manager: string;
  team: string;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  pointsFor: number;
  pointsAgainst: number;
  pointsForRank: number;
  pointsAgainstRank: number;
  allPlay: AllPlayRecord;
  /** All-play win equivalents divided by the number of weekly opponents. */
  expectedWins: number;
  /** Actual wins minus expected. Positive means the schedule was kind. */
  luck: number;
  averageWeeklyRank: number;
  /** Standard deviation of weekly scores. Lower is steadier. */
  consistency: number;
  highWeek: WeeklyLine | null;
  lowWeek: WeeklyLine | null;
  weeks: WeeklyLine[];
}

/** Every manager's score in a given week, keyed by slug. */
function weekScores(review: SeasonReview, week: number): Map<string, number> {
  const scores = new Map<string, number>();
  for (const m of review.matchups) {
    if (m.week !== week) continue;
    scores.set(m.manager1, m.points1);
    scores.set(m.manager2, m.points2);
  }
  return scores;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function standardDeviation(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance =
    values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Rank among a set of scores, 1 being the highest. Equal scores share the
 * better rank and the next distinct score skips, so two firsts are followed by
 * a third rather than a second.
 */
function rankOf(value: number, all: number[]): number {
  return 1 + all.filter((v) => v > value).length;
}

export function computeSeasonMetrics(
  review: SeasonReview,
  slug: string
): SeasonMetrics | null {
  const standing = review.standings.find((s) => s.slug === slug);
  if (!standing) return null;

  const allPointsFor = review.standings.map((s) => s.pointsFor);
  const allPointsAgainst = review.standings.map((s) => s.pointsAgainst);

  const weeks: WeeklyLine[] = [];
  const seasonAllPlay: AllPlayRecord = {
    wins: 0,
    losses: 0,
    ties: 0,
    winEquivalents: 0,
  };

  const myMatchups = review.matchups
    .filter((m) => m.manager1 === slug || m.manager2 === slug)
    .sort((a, b) => a.week - b.week);

  for (const m of myMatchups) {
    const mine = m.manager1 === slug ? m.points1 : m.points2;
    const theirs = m.manager1 === slug ? m.points2 : m.points1;
    const opponentSlug = m.manager1 === slug ? m.manager2 : m.manager1;

    const scores = weekScores(review, m.week);
    const others = [...scores.entries()]
      .filter(([s]) => s !== slug)
      .map(([, v]) => v);

    const allPlay: AllPlayRecord = {
      wins: others.filter((v) => v < mine).length,
      losses: others.filter((v) => v > mine).length,
      ties: others.filter((v) => v === mine).length,
      winEquivalents: 0,
    };
    allPlay.winEquivalents = allPlay.wins + allPlay.ties * 0.5;

    seasonAllPlay.wins += allPlay.wins;
    seasonAllPlay.losses += allPlay.losses;
    seasonAllPlay.ties += allPlay.ties;
    seasonAllPlay.winEquivalents += allPlay.winEquivalents;

    const everyone = [...scores.values()];

    weeks.push({
      week: m.week,
      points: mine,
      opponentSlug,
      opponentPoints: theirs,
      result: mine > theirs ? "W" : mine < theirs ? "L" : "T",
      margin: round2(mine - theirs),
      leagueRank: rankOf(mine, everyone),
      leagueHigh: Math.max(...everyone),
      leagueLow: Math.min(...everyone),
      leagueMedian: round2(median(everyone)),
      allPlay,
    });
  }

  // Divide by the opponents faced each week, not by a hardcoded 11, so a
  // season played with a different number of teams still reports sensibly.
  const opponentsPerWeek = Math.max(1, review.standings.length - 1);
  const expectedWins = seasonAllPlay.winEquivalents / opponentsPerWeek;

  const sortedByPoints = [...weeks].sort((a, b) => b.points - a.points);

  return {
    slug,
    manager: standing.manager,
    team: standing.team,
    rank: standing.rank,
    wins: standing.wins,
    losses: standing.losses,
    ties: standing.ties,
    pointsFor: standing.pointsFor,
    pointsAgainst: standing.pointsAgainst,
    pointsForRank: rankOf(standing.pointsFor, allPointsFor),
    pointsAgainstRank: rankOf(standing.pointsAgainst, allPointsAgainst),
    allPlay: seasonAllPlay,
    expectedWins: round2(expectedWins),
    luck: round2(standing.wins - expectedWins),
    averageWeeklyRank:
      weeks.length > 0
        ? round2(weeks.reduce((s, w) => s + w.leagueRank, 0) / weeks.length)
        : 0,
    consistency: round2(standardDeviation(weeks.map((w) => w.points))),
    highWeek: sortedByPoints[0] ?? null,
    lowWeek: sortedByPoints[sortedByPoints.length - 1] ?? null,
    weeks,
  };
}

/** Season metrics for every manager, worst finish first. */
export function computeAllSeasonMetrics(review: SeasonReview): SeasonMetrics[] {
  return review.standings
    .map((s) => computeSeasonMetrics(review, s.slug))
    .filter((m): m is SeasonMetrics => m !== null)
    .sort((a, b) => b.rank - a.rank);
}

// ── Lineup metrics ────────────────────────────────────────────────

export interface LineupCandidate {
  player: string;
  position: string;
  points: number;
  /** Was in the starting lineup that week. */
  started: boolean;
}

export interface OptimalSlot {
  slot: string;
  player: string;
  position: string;
  points: number;
  started: boolean;
}

export interface WeekLineupAnalysis {
  week: number;
  /** The official team score: the sum of what the starters actually scored. */
  actual: number;
  optimal: number | null;
  optimalLineup: OptimalSlot[] | null;
  /** Optimal minus actual. Not the bench total. */
  pointsLeftOnBench: number | null;
  /** Actual as a share of optimal, 0 to 1. */
  efficiency: number | null;
  /** This week's loss would have been a win with the optimal lineup. */
  flippable: boolean;
  startedQb: { player: string; points: number } | null;
  bestQb: { player: string; points: number } | null;
  qbDelta: number | null;
}

export interface LineupMetrics {
  weeks: WeekLineupAnalysis[];
  totalActual: number;
  totalOptimal: number | null;
  totalPointsLeftOnBench: number | null;
  efficiency: number | null;
  /** Week numbers of losses the optimal lineup would have won. */
  flippableLosses: number[];
  /** Points given up across the season by starting the wrong quarterback. */
  qbDeltaTotal: number | null;
  worstWeek: WeekLineupAnalysis | null;
}

/**
 * The players who could legally have been started that week: the starters and
 * the bench, never the IR, deduplicated by name, and only those with a
 * displayed score. A player Yahoo showed blank cannot be valued, so he is left
 * out rather than counted as a zero-point option.
 */
export function lineupPool(lineup: WeekLineup): LineupCandidate[] {
  const seen = new Set<string>();
  const pool: LineupCandidate[] = [];

  const add = (p: LineupPlayer, started: boolean) => {
    if (p.points === null) return;
    if (seen.has(p.player)) return;
    seen.add(p.player);
    pool.push({
      player: p.player,
      position: normalizePosition(p.position),
      points: p.points,
      started,
    });
  };

  for (const p of lineup.starters) add(p, true);
  for (const p of lineup.bench) add(p, false);

  return pool;
}

/**
 * The highest-scoring legal lineup from a pool.
 *
 * Exact rather than greedy: every flex-eligible player is tried in the flex
 * slot and the rest of the lineup filled from what remains, taking the best
 * result. With one flexible slot a greedy fill happens to be optimal, but only
 * by an argument a reader has to reconstruct; twenty-two candidates are cheap
 * enough to settle it by enumeration instead.
 *
 * Returns null when the pool cannot field a legal lineup, which is the honest
 * answer for a week that was not fully transcribed.
 */
export function optimalLineup(
  pool: LineupCandidate[],
  shape: RosterShape = ROSTER_SHAPE_2026
): { total: number; slots: OptimalSlot[] } | null {
  const byPosition = (position: string, from: LineupCandidate[]) =>
    from
      .filter((c) => c.position === position)
      .sort((a, b) => b.points - a.points);

  const fillBase = (
    from: LineupCandidate[]
  ): { slots: OptimalSlot[]; total: number } | null => {
    const slots: OptimalSlot[] = [];
    let total = 0;

    for (const { position, count } of shape.base) {
      const available = byPosition(position, from).slice(0, count);
      if (available.length < count) return null;
      for (const c of available) {
        slots.push({
          slot: position,
          player: c.player,
          position: c.position,
          points: c.points,
          started: c.started,
        });
        total += c.points;
      }
    }

    return { slots, total };
  };

  /**
   * Put the flex where the real lineup puts it, rather than on the end.
   *
   * Yahoo renders the flex directly after the last base slot it could have
   * been filled from — for 2026 that is after the tight end, giving QB, RB,
   * RB, WR, WR, WR, TE, FLEX, K, DEF. The optimal lineup is shown next to a
   * real one, so a different order reads as a different kind of lineup
   * rather than the same lineup chosen better. The position is derived from
   * the shape, so a league that flexed a quarterback would order correctly
   * too.
   */
  const inLineupOrder = (slots: OptimalSlot[]): OptimalSlot[] => {
    const lastFlexEligible = shape.base
      .map((b) => b.position)
      .lastIndexOf(
        [...shape.base]
          .reverse()
          .find((b) => shape.flex.positions.includes(b.position))?.position ??
          ""
      );
    if (lastFlexEligible < 0) return slots;

    const after = new Set(
      shape.base.slice(lastFlexEligible + 1).map((b) => b.position)
    );
    const flex = slots.filter((s) => s.slot === "FLEX");
    const rest = slots.filter((s) => s.slot !== "FLEX");
    return [
      ...rest.filter((s) => !after.has(s.slot)),
      ...flex,
      ...rest.filter((s) => after.has(s.slot)),
    ];
  };

  const flexEligible = pool.filter((c) =>
    shape.flex.positions.includes(c.position)
  );

  // A shape with no flex slot: fill the base requirements and stop.
  if (shape.flex.count === 0) {
    const filled = fillBase(pool);
    return filled ? { total: round2(filled.total), slots: filled.slots } : null;
  }

  let best: { total: number; slots: OptimalSlot[] } | null = null;

  for (const flex of flexEligible) {
    const remaining = pool.filter((c) => c !== flex);
    const filled = fillBase(remaining);
    if (!filled) continue;

    const total = filled.total + flex.points;
    if (best === null || total > best.total) {
      best = {
        total,
        slots: [
          ...filled.slots,
          {
            slot: "FLEX",
            player: flex.player,
            position: flex.position,
            points: flex.points,
            started: flex.started,
          },
        ],
      };
    }
  }

  return best
    ? { total: round2(best.total), slots: inLineupOrder(best.slots) }
    : null;
}

/** The official score: what the starters actually put up. */
function actualScore(lineup: WeekLineup): number {
  return round2(
    lineup.starters.reduce((s, p) => s + (p.points ?? 0), 0)
  );
}

export function analyzeLineups(
  manager: ManagerSeason,
  games: { week: number; opponentPoints: number; result?: string }[],
  shape: RosterShape = ROSTER_SHAPE_2026
): LineupMetrics {
  const opponentByWeek = new Map(
    games.map((g) => [g.week, g.opponentPoints])
  );

  const weeks: WeekLineupAnalysis[] = [];

  for (const lineup of [...manager.lineups].sort((a, b) => a.week - b.week)) {
    const pool = lineupPool(lineup);
    const best = optimalLineup(pool, shape);
    const actual = actualScore(lineup);
    const opponentPoints = opponentByWeek.get(lineup.week) ?? null;

    const startedQbPlayer = lineup.starters.find(
      (p) => normalizePosition(p.position) === "QB" && p.points !== null
    );
    const bestQbCandidate = pool
      .filter((c) => c.position === "QB")
      .sort((a, b) => b.points - a.points)[0];

    const startedQb = startedQbPlayer
      ? { player: startedQbPlayer.player, points: startedQbPlayer.points as number }
      : null;
    const bestQb = bestQbCandidate
      ? { player: bestQbCandidate.player, points: bestQbCandidate.points }
      : null;

    weeks.push({
      week: lineup.week,
      actual,
      optimal: best ? best.total : null,
      optimalLineup: best ? best.slots : null,
      pointsLeftOnBench: best ? round2(best.total - actual) : null,
      efficiency:
        best && best.total !== 0 ? round2(actual / best.total) : null,
      flippable:
        best !== null &&
        opponentPoints !== null &&
        actual < opponentPoints &&
        best.total > opponentPoints,
      startedQb,
      bestQb,
      qbDelta:
        startedQb && bestQb ? round2(bestQb.points - startedQb.points) : null,
    });
  }

  const totalActual = round2(weeks.reduce((s, w) => s + w.actual, 0));
  const everyWeekOptimal = weeks.length > 0 && weeks.every((w) => w.optimal !== null);
  const totalOptimal = everyWeekOptimal
    ? round2(weeks.reduce((s, w) => s + (w.optimal as number), 0))
    : null;

  const qbWeeks = weeks.filter((w) => w.qbDelta !== null);

  const byBench = weeks
    .filter((w) => w.pointsLeftOnBench !== null)
    .sort(
      (a, b) =>
        (b.pointsLeftOnBench as number) - (a.pointsLeftOnBench as number)
    );

  return {
    weeks,
    totalActual,
    totalOptimal,
    totalPointsLeftOnBench:
      totalOptimal !== null ? round2(totalOptimal - totalActual) : null,
    efficiency:
      totalOptimal !== null && totalOptimal !== 0
        ? round2(totalActual / totalOptimal)
        : null,
    flippableLosses: weeks.filter((w) => w.flippable).map((w) => w.week),
    qbDeltaTotal:
      qbWeeks.length > 0
        ? round2(qbWeeks.reduce((s, w) => s + (w.qbDelta as number), 0))
        : null,
    worstWeek: byBench[0] ?? null,
  };
}

// ── Draft retention ───────────────────────────────────────────────

export interface RetentionRow {
  round: number;
  pick: number;
  player: string;
  position: string;
  keeper: boolean;
  retained: boolean;
  /** Where the player finished at his position, when that is known. */
  posRank: number | null;
  fantasyPoints: number | null;
}

export interface DraftRetention {
  drafted: number;
  retained: number;
  keepers: number;
  keepersRetained: number;
  /** Retained as a share of drafted, 0 to 1. */
  retentionRate: number | null;
  rows: RetentionRow[];
}

export function computeDraftRetention(
  manager: ManagerSeason,
  /** Season finishes by player name. Absent players simply report null. */
  stats?: Map<string, PlayerSeasonStat>
): DraftRetention | null {
  if (manager.draft.length === 0) return null;

  const onRoster = new Set(manager.roster.map((r) => r.player));

  const rows: RetentionRow[] = manager.draft
    .map((p) => {
      const finish = stats?.get(p.player) ?? null;
      return {
        round: p.round,
        pick: p.pick,
        player: p.player,
        position: normalizePosition(p.position),
        keeper: p.keeper,
        retained: onRoster.has(p.player),
        posRank: finish?.posRank ?? null,
        fantasyPoints: finish?.fantasyPoints ?? null,
      };
    })
    .sort((a, b) => a.pick - b.pick);

  const retained = rows.filter((r) => r.retained).length;
  const keepers = rows.filter((r) => r.keeper);

  return {
    drafted: rows.length,
    retained,
    keepers: keepers.length,
    keepersRetained: keepers.filter((r) => r.retained).length,
    retentionRate: rows.length > 0 ? round2(retained / rows.length) : null,
    rows,
  };
}

// ── Roster turnover ───────────────────────────────────────────────

export interface TurnoverSummary {
  /** Rows in the visible transaction log, which is not Yahoo's move count. */
  loggedMoves: number;
  adds: number;
  drops: number;
  waiverClaims: number;
  freeAgentAdds: number;
  /** Players added and still on the roster entering the review week. */
  addsRetained: number;
}

export function computeTurnover(manager: ManagerSeason): TurnoverSummary {
  const onRoster = new Set(manager.roster.map((r) => r.player));
  const tx = manager.transactions;

  return {
    loggedMoves: tx.length,
    adds: tx.filter((t) => t.added !== null).length,
    drops: tx.filter((t) => t.dropped !== null).length,
    waiverClaims: tx.filter((t) => t.type.toLowerCase() === "waiver").length,
    freeAgentAdds: tx.filter((t) => t.type.toLowerCase() === "fa").length,
    addsRetained: tx.filter((t) => t.added !== null && onRoster.has(t.added))
      .length,
  };
}

// ── What the roster was worth ─────────────────────────────────────

export interface RosterValueRow {
  slot: string;
  player: string;
  position: string;
  posRank: number | null;
  fantasyPoints: number | null;
}

export interface RosterValue {
  rows: RosterValueRow[];
  /** Roster spots with a known season finish, out of the whole roster. */
  known: number;
  total: number;
  /**
   * Players who finished inside the top `leagueSize` at their position — the
   * rough bar for "worth starting every week" in a league that size.
   */
  startable: RosterValueRow[];
  /**
   * The best finish the manager held at each of RB, WR and TE, listed
   * separately and never collapsed into one number.
   *
   * Position ranks are NOT comparable across positions: TE15 outranks RB19 on
   * paper while scoring well under half the points, because the pool of
   * useful tight ends is far shallower than the pool of useful backs. An
   * earlier version of this metric reported a single "best skill finish" by
   * taking the smallest rank, and duly announced a 110-point tight end as the
   * best player on a roster that also held a 267-point running back. Reporting
   * the three separately is the only honest form.
   */
  bestSkill: RosterValueRow[];
  /** The highest-scoring player outside QB, K and DEF; points do compare. */
  topScoringSkill: RosterValueRow | null;
  /** Rows the manager held at each position, best rank first. */
  byPosition: { position: string; rows: RosterValueRow[] }[];
}

const SKILL_POSITIONS = ["RB", "WR", "TE"];
const POSITION_ORDER = ["QB", "RB", "WR", "TE", "K", "DEF"];

export function computeRosterValue(
  manager: ManagerSeason,
  stats: Map<string, PlayerSeasonStat>,
  /** Teams in the league, which sets the top-N "startable" bar. */
  leagueSize = 12
): RosterValue | null {
  if (manager.roster.length === 0) return null;

  return rosterValueFrom(
    manager.roster.map((spot) => {
      const finish = stats.get(spot.player) ?? null;
      return {
        slot: spot.slot,
        player: spot.player,
        position: normalizePosition(spot.position),
        posRank: finish?.posRank ?? null,
        fantasyPoints: finish?.fantasyPoints ?? null,
      };
    }),
    leagueSize
  );
}

/**
 * Roster value for a manager nobody has transcribed yet.
 *
 * The ownership column in the player list names a roster on its own, so this
 * works with no manager file at all. The cost is that there are no lineup
 * slots to report — every row reads as rostered, not started — which is why
 * `slot` comes back as the position rather than a lie about where he played.
 */
export function computeRosterValueFromStats(
  owned: PlayerSeasonStat[],
  leagueSize = 12
): RosterValue | null {
  if (owned.length === 0) return null;

  return rosterValueFrom(
    owned.map((p) => ({
      slot: normalizePosition(p.position),
      player: p.player,
      position: normalizePosition(p.position),
      posRank: p.posRank,
      fantasyPoints: p.fantasyPoints,
    })),
    leagueSize
  );
}

function rosterValueFrom(
  rows: RosterValueRow[],
  leagueSize: number
): RosterValue {
  const ranked = rows.filter(
    (r): r is RosterValueRow & { posRank: number } => r.posRank !== null
  );

  const skill = ranked.filter((r) => SKILL_POSITIONS.includes(r.position));

  const bestSkill = SKILL_POSITIONS.map((position) => {
    const best = skill
      .filter((r) => r.position === position)
      .sort((a, b) => a.posRank - b.posRank)[0];
    return best ?? null;
  }).filter((r): r is RosterValueRow & { posRank: number } => r !== null);

  const scored = skill
    .filter((r) => r.fantasyPoints !== null)
    .sort((a, b) => (b.fantasyPoints ?? 0) - (a.fantasyPoints ?? 0));

  const byPosition = POSITION_ORDER.map((position) => ({
    position,
    rows: rows
      .filter((r) => r.position === position)
      .sort((a, b) => (a.posRank ?? Infinity) - (b.posRank ?? Infinity)),
  })).filter((group) => group.rows.length > 0);

  return {
    rows,
    known: ranked.length,
    total: rows.length,
    startable: ranked
      .filter((r) => r.posRank <= leagueSize)
      .sort((a, b) => a.posRank - b.posRank),
    bestSkill,
    topScoringSkill: scored[0] ?? null,
    byPosition,
  };
}
