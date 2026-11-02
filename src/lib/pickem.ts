/**
 * Derived views over the weekly pick'em cards.
 *
 * Everything here is a pure function of `src/data/pickem.json` so the page
 * stays independent of the Yahoo feed, which is what the contest needs while
 * API access is broken.
 */

export interface PickemTeam {
  seed: number;
  name: string;
  record: string;
}

export interface PickemGame {
  id: number;
  teams: PickemTeam[];
}

export interface PickemPick {
  team: string;
  total: number;
}

export interface PickemEntry {
  name: string;
  picks: PickemPick[];
  total: number;
}

/**
 * One game's score. `scores` is index-aligned with the game's own `teams`,
 * which is why results carry no team names: there is nothing to misspell.
 *
 * `projected` is Yahoo's projected finish for each team. Yahoo collapses it
 * onto the live score once a team has nobody left to play, which is the only
 * reliable signal for whether a number can still move, so it is what tells
 * this page when a game is over. `final` is a manual override for when
 * projections are unavailable.
 */
export interface PickemResult {
  scores: number[] | null;
  projected?: number[] | null;
  final?: boolean;
}

export interface PickemData {
  season: number;
  week: number;
  roster: string[];
  games: PickemGame[];
  entries: PickemEntry[];
  results?: PickemResult[];
}

/**
 * A game's live score, with both "who won" and "what the score was" derived
 * rather than typed. The two are deliberately separate: a game can have a
 * settled winner while its score is still climbing.
 */
export interface GameScore {
  /** Index-aligned with the game's teams; null when no score is in yet. */
  scores: number[] | null;
  /** Who is ahead right now. Null when level or when no score is in yet. */
  leader: string | null;
  /** Combined score so far; null when no score is in yet. */
  total: number | null;
  /** True when neither score can move again, so the total can be trusted. */
  final: boolean;
  /**
   * The winner, once the result can no longer change. This happens as soon as
   * the trailing team runs out of players, which is usually before the game
   * is final: the leader can still pile on, but nobody can catch them.
   */
  winner: string | null;
}

/**
 * Reads the score slot for each game. A result whose numbers do not line up
 * with the matchup is reported rather than guessed at, and treated as no score
 * at all, so one bad row cannot mark the whole league wrong.
 */
export function buildScores(data: PickemData): {
  scores: GameScore[];
  problems: string[];
} {
  const { games, results = [] } = data;
  const problems: string[] = [];

  const scores = games.map((game, i): GameScore => {
    const result = results[i];
    const blank: GameScore = {
      scores: null,
      leader: null,
      total: null,
      final: false,
      winner: null,
    };
    if (result === undefined) return blank;

    const raw = result.scores;
    if (raw === null || raw === undefined) {
      if (result.final) {
        problems.push(`Game ${game.id} is marked final but has no score`);
      }
      return blank;
    }

    if (raw.length !== game.teams.length || raw.some((n) => !isFinite(n))) {
      problems.push(
        `Game ${game.id} needs ${game.teams.length} numeric scores, one per team`,
      );
      return blank;
    }

    const projected = result.projected ?? null;
    if (
      projected !== null &&
      (projected.length !== raw.length || projected.some((n) => !isFinite(n)))
    ) {
      problems.push(
        `Game ${game.id} needs ${game.teams.length} numeric projections, one per team`,
      );
      return blank;
    }

    // A team whose projection has caught up to its score has nobody left to
    // play, so its number is fixed for the rest of the week.
    const done = raw.map((n, t) =>
      projected === null ? (result.final ?? false) : n >= projected[t],
    );

    const best = Math.max(...raw);
    const atBest = raw.filter((n) => n === best).length;
    // A level game crowns nobody, the same way an even split of picks does.
    const leader =
      atBest > 1 ? null : (game.teams[raw.indexOf(best)]?.name ?? null);

    const final = (result.final ?? false) || done.every(Boolean);
    // Everyone except the leader has to be finished for the result to be safe;
    // whether the leader is still scoring is irrelevant, since their lead can
    // only grow.
    const chasersDone = done.every((d, t) => d || game.teams[t]?.name === leader);

    return {
      scores: raw,
      leader,
      total: raw.reduce((sum, n) => sum + n, 0),
      final,
      winner: leader !== null && chasersDone ? leader : null,
    };
  });

  return { scores, problems };
}

export interface GameBoard {
  game: PickemGame;
  tally: { team: PickemTeam; backers: string[] }[];
  votes: number;
  averageTotal: number;
  /** Null when the room is split evenly, so a 4-4 game crowns nobody. */
  consensus: string | null;
  /** Live or final score, so the board doubles as a scoreboard on Sunday. */
  score: GameScore;
}

export function buildBoard(data: PickemData): GameBoard[] {
  const { games, entries } = data;
  const { scores } = buildScores(data);

  return games.map((game, index) => {
    const tally = game.teams.map((team) => ({
      team,
      backers: entries
        .filter((e) => e.picks[index]?.team === team.name)
        .map((e) => e.name),
    }));

    const votes = entries.length;
    const counts = tally.map((t) => t.backers.length);
    const topCount = counts.length > 0 ? Math.max(...counts) : 0;
    const tied = counts.filter((c) => c === topCount).length > 1;

    const averageTotal =
      votes > 0
        ? entries.reduce((sum, e) => sum + (e.picks[index]?.total ?? 0), 0) /
          votes
        : 0;

    return {
      game,
      tally,
      votes,
      averageTotal,
      consensus:
        votes === 0 || tied
          ? null
          : (tally.find((t) => t.backers.length === topCount)?.team.name ??
            null),
      score: scores[index],
    };
  });
}

export interface AgreementMatrix {
  names: string[];
  /** rows[i][j] is how many of the games i and j picked the same way. */
  rows: number[][];
  gameCount: number;
  pairs: { a: string; b: string; agreed: number }[];
}

/**
 * How alike each pair of cards is. The pair list is sorted most-alike first,
 * which is where the "identical card" callouts come from.
 */
export function buildAgreement(data: PickemData): AgreementMatrix {
  const entries = data.entries;
  const names = entries.map((e) => e.name);
  const gameCount = data.games.length;

  const agreed = (a: PickemEntry, b: PickemEntry) =>
    data.games.reduce(
      (sum, _game, i) =>
        sum + (a.picks[i]?.team === b.picks[i]?.team ? 1 : 0),
      0,
    );

  const rows = entries.map((a) => entries.map((b) => agreed(a, b)));

  const pairs: AgreementMatrix["pairs"] = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      pairs.push({
        a: entries[i].name,
        b: entries[j].name,
        agreed: rows[i][j],
      });
    }
  }
  pairs.sort((x, y) => y.agreed - x.agreed);

  return { names, rows, gameCount, pairs };
}

/**
 * Managers whose cards are identical, grouped rather than listed pair by
 * pair. Picking the same way is transitive, so three managers with the same
 * card are one bloc of three, not three separate pairs.
 *
 * Only the picked teams count, not the predicted scores, which is the same
 * thing `agreed === gameCount` means in the pair list.
 */
export function buildIdenticalGroups(data: PickemData): string[][] {
  // With no games every card is trivially "identical"; that is noise.
  if (data.games.length === 0) return [];

  const byCard = new Map<string, string[]>();
  for (const entry of data.entries) {
    const key = data.games
      .map((_game, i) => entry.picks[i]?.team ?? "")
      .join("\u0000");
    const group = byCard.get(key);
    if (group) group.push(entry.name);
    else byCard.set(key, [entry.name]);
  }

  return [...byCard.values()]
    .filter((group) => group.length > 1)
    .map((group) => [...group].sort((a, b) => a.localeCompare(b)))
    .sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

export interface GameSpread {
  game: PickemGame;
  min: number;
  max: number;
  average: number;
  marks: { name: string; total: number }[];
  lowest: string[];
  highest: string[];
}

export interface SpreadView {
  spreads: GameSpread[];
  /** Shared axis bounds so games can be compared against each other. */
  scaleMin: number;
  scaleMax: number;
}

/**
 * Per-game range of predicted combined scores. The axis is shared across all
 * six games on purpose: a game everyone agrees on can still have the widest
 * disagreement about the score, and a per-game axis would hide that.
 */
export function buildSpreads(data: PickemData): SpreadView {
  const { games, entries } = data;

  const spreads: GameSpread[] = games.map((game, index) => {
    const marks = entries
      .map((e) => ({ name: e.name, total: e.picks[index]?.total ?? 0 }))
      .sort((a, b) => a.total - b.total);

    const totals = marks.map((m) => m.total);
    const min = totals.length > 0 ? Math.min(...totals) : 0;
    const max = totals.length > 0 ? Math.max(...totals) : 0;
    const average =
      totals.length > 0
        ? totals.reduce((s, t) => s + t, 0) / totals.length
        : 0;

    return {
      game,
      min,
      max,
      average,
      marks,
      lowest: marks.filter((m) => m.total === min).map((m) => m.name),
      highest: marks.filter((m) => m.total === max).map((m) => m.name),
    };
  });

  const allTotals = spreads.flatMap((s) => s.marks.map((m) => m.total));
  const rawMin = allTotals.length > 0 ? Math.min(...allTotals) : 0;
  const rawMax = allTotals.length > 0 ? Math.max(...allTotals) : 0;

  return {
    spreads,
    scaleMin: Math.floor(rawMin / 25) * 25,
    scaleMax: Math.ceil(rawMax / 25) * 25,
  };
}

/**
 * How often someone backed the side the room did not. Games with no consensus
 * do not count against anyone, since there was no grain to go against.
 */
export function buildContrarians(
  data: PickemData,
  board: GameBoard[],
): { name: string; against: number }[] {
  return data.entries
    .map((entry) => ({
      name: entry.name,
      against: entry.picks.filter(
        (pick, i) =>
          board[i]?.consensus !== null && board[i]?.consensus !== pick.team,
      ).length,
    }))
    .sort((a, b) => b.against - a.against || a.name.localeCompare(b.name));
}

export interface ScoreRow {
  name: string;
  /** Per game: true right, false wrong, null not decided yet. */
  marks: (boolean | null)[];
  correct: number;
  /** The manager's own predicted tiebreaker, carried through for display. */
  predicted: number;
  /** Distance from the real combined total; null until every game is final. */
  tiebreakerDiff: number | null;
  /** Shared by managers who are genuinely tied. */
  rank: number;
}

export interface Scoreboard {
  rows: ScoreRow[];
  /** Games with a known winner. */
  decided: number;
  gameCount: number;
  /** Sum of the real totals; null until every game is final. */
  actualTotal: number | null;
  complete: boolean;
  /**
   * Malformed result rows. Surfaced in the UI rather than thrown, so one bad
   * entry made mid-weekend cannot blank the page or quietly mark everybody
   * wrong.
   */
  problems: string[];
}

export function buildScoreboard(data: PickemData): Scoreboard {
  const { games, entries } = data;
  const { scores, problems } = buildScores(data);

  // Picks settle as soon as the result is beyond doubt, which is earlier than
  // the final whistle: once the chasing team is out of players, the lead
  // cannot be overturned no matter how many points the leader adds.
  const winners = scores.map((s) => s.winner);

  // The tiebreaker is a different question, and a stricter one. It is the sum
  // of the real combined scores, so it has to wait for every last point.
  const everyGameFinal =
    games.length > 0 && scores.every((s) => s.final && s.total !== null);
  const actualTotal = everyGameFinal
    ? scores.reduce((sum, s) => sum + (s.total ?? 0), 0)
    : null;

  const scored = entries.map((entry) => {
    const marks = games.map((_, i) => {
      const winner = winners[i];
      if (winner === null) return null;
      return entry.picks[i]?.team === winner;
    });

    return {
      name: entry.name,
      marks,
      correct: marks.filter((m) => m === true).length,
      predicted: entry.total,
      tiebreakerDiff:
        actualTotal === null ? null : Math.abs(entry.total - actualTotal),
    };
  });

  // Most games right wins; the tiebreaker only separates people once it is
  // actually known, so before then equal records stay equal.
  scored.sort(
    (a, b) =>
      b.correct - a.correct ||
      (a.tiebreakerDiff ?? 0) - (b.tiebreakerDiff ?? 0) ||
      a.name.localeCompare(b.name),
  );

  const rows: ScoreRow[] = scored.map((row, i, all) => {
    const prev = all[i - 1];
    const ties =
      prev !== undefined &&
      prev.correct === row.correct &&
      prev.tiebreakerDiff === row.tiebreakerDiff;
    return { ...row, rank: ties ? 0 : i + 1 };
  });

  // Second pass so tied managers share the rank of the first of their group.
  rows.forEach((row, i) => {
    if (row.rank === 0) row.rank = rows[i - 1].rank;
  });

  const decided = winners.filter((w) => w !== null).length;

  return {
    rows,
    decided,
    gameCount: games.length,
    actualTotal,
    // Keyed off every game being final rather than off `decided`, so a final
    // game that ended level does not leave the week permanently unfinished.
    complete: everyGameFinal,
    problems,
  };
}

export interface Scenario {
  /** Winner of each pivotal game, index-aligned with `pivotal`. */
  outcome: string[];
  /** Who would finish on the most games right, sharing it if tied. */
  winners: string[];
  topCorrect: number;
  /**
   * Groups of winners the tiebreaker cannot separate. Two cards predicting
   * the same total are the same distance from whatever the real total turns
   * out to be, so no result can ever split them: they finish dead level and
   * share the week.
   */
  deadHeat: string[][];
}

/**
 * What one manager still needs, in the fewest words that are true.
 *
 * Most of the time a card's hopes come down to a couple of results going its
 * way, which is worth saying plainly rather than making someone find their own
 * row in a truth table. `needs` is that short answer. It is only filled in
 * when the requirements describe every winning branch exactly; when a card
 * survives through a scattered set of combinations that no single list of
 * requirements captures, `combos` carries them instead.
 */
export interface WinPath {
  name: string;
  /** Nothing left can stop them. */
  certain: boolean;
  /** Results they need, as the game and the team that has to win it. */
  needs: { gameId: number; team: string }[];
  /** Every winning combination, used only when `needs` cannot describe them. */
  combos: { gameId: number; team: string }[][];
}

export interface Outlook {
  /**
   * Unsettled games the room disagreed on. These are the only ones that can
   * still change the order.
   */
  pivotal: PickemGame[];
  /**
   * Unsettled games every card picked the same way. They still move scores,
   * but they move every card by the same amount, so they cannot change who
   * ends up on top. Worth naming rather than padding the table with.
   */
  unanimous: PickemGame[];
  /** Every way the pivotal games can fall, and who would lead in each. */
  scenarios: Scenario[];
  /** Managers who cannot finish on top whatever happens.  */
  eliminated: string[];
  alive: string[];
  /** What each still-alive manager needs, in roster order. */
  paths: WinPath[];
}

/**
 * What is still up for grabs. Elimination is decided by enumeration rather
 * than arithmetic on best-case totals, because who ends up on top depends on
 * how the remaining games interact: the same result that lifts one card
 * lifts the cards that picked alongside it.
 *
 * Finishing level still counts as alive, since the tiebreaker has not been
 * applied at that point and could fall either way.
 */
export function buildOutlook(data: PickemData): Outlook {
  const { games, entries } = data;
  const { scores } = buildScores(data);
  const settled = scores.map((s) => s.winner);

  // Games already in the bag, counted once rather than inside every branch.
  const base = entries.map(
    (entry) =>
      settled.filter((w, i) => w !== null && entry.picks[i]?.team === w).length,
  );

  const open = games.map((_, i) => i).filter((i) => settled[i] === null);
  const divides = (i: number) =>
    new Set(entries.map((e) => e.picks[i]?.team).filter(Boolean)).size > 1;
  const pivotalIndexes = open.filter(divides);
  const unanimousIndexes = open.filter((i) => !divides(i));

  // Every combination of the pivotal games. Two outcomes per game and at most
  // six games means this tops out at 64 branches.
  let outcomes: string[][] = [[]];
  for (const i of pivotalIndexes) {
    outcomes = outcomes.flatMap((sofar) =>
      games[i].teams.map((team) => [...sofar, team.name]),
    );
  }

  const scenarios: Scenario[] = outcomes.map((outcome) => {
    const totals = entries.map(
      (entry, e) =>
        base[e] +
        pivotalIndexes.filter((gi, k) => entry.picks[gi]?.team === outcome[k])
          .length,
    );
    const topCorrect = totals.length > 0 ? Math.max(...totals) : 0;
    const top = entries.filter((_entry, e) => totals[e] === topCorrect);

    // Cards predicting the same tiebreaker total can never be separated by
    // it, however the week finishes.
    const byPredicted = new Map<number, string[]>();
    for (const entry of top) {
      const same = byPredicted.get(entry.total);
      if (same) same.push(entry.name);
      else byPredicted.set(entry.total, [entry.name]);
    }

    return {
      outcome,
      topCorrect,
      winners: top
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b)),
      deadHeat: [...byPredicted.values()]
        .filter((group) => group.length > 1)
        .map((group) => [...group].sort((a, b) => a.localeCompare(b))),
    };
  });

  const canWin = new Set(scenarios.flatMap((s) => s.winners));

  const paths: WinPath[] = [];
  for (const entry of entries) {
    const winning = scenarios.filter((s) => s.winners.includes(entry.name));
    if (winning.length === 0) continue;

    if (winning.length === scenarios.length) {
      paths.push({ name: entry.name, certain: true, needs: [], combos: [] });
      continue;
    }

    // A game is a requirement when every branch this card survives has the
    // same result in it.
    const fixed = pivotalIndexes.map((_gi, k) =>
      winning.every((s) => s.outcome[k] === winning[0].outcome[k]),
    );
    const needs = pivotalIndexes
      .map((gi, k) => ({ gameId: games[gi].id, team: winning[0].outcome[k], k }))
      .filter((n) => fixed[n.k])
      .map(({ gameId, team }) => ({ gameId, team }));

    // Those requirements only tell the whole story if the games they leave
    // open can fall any way at all. If the card needs a particular mix, no
    // list of must-win games can describe it and the branches have to be shown.
    const freeBranches = pivotalIndexes.reduce(
      (n, gi, k) => (fixed[k] ? n : n * games[gi].teams.length),
      1,
    );
    const exact = winning.length === freeBranches;

    paths.push({
      name: entry.name,
      certain: false,
      needs: exact ? needs : [],
      combos: exact
        ? []
        : winning.map((s) =>
            s.outcome.map((team, k) => ({
              gameId: games[pivotalIndexes[k]].id,
              team,
            })),
          ),
    });
  }

  return {
    pivotal: pivotalIndexes.map((i) => games[i]),
    unanimous: unanimousIndexes.map((i) => games[i]),
    scenarios,
    eliminated: entries.filter((e) => !canWin.has(e.name)).map((e) => e.name),
    alive: entries.filter((e) => canWin.has(e.name)).map((e) => e.name),
    paths,
  };
}

/** Position of a value on the shared axis, as a 0-100 percentage. */
export function axisPosition(
  value: number,
  scaleMin: number,
  scaleMax: number,
): number {
  if (scaleMax <= scaleMin) return 0;
  const pct = ((value - scaleMin) / (scaleMax - scaleMin)) * 100;
  return Math.min(100, Math.max(0, pct));
}
