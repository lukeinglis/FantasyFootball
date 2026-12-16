import type {
  LeagueDraft,
  LeagueDraftPick,
  LeagueLineups,
  LeagueTransactions,
  PlayerSeasonStats,
  ReviewTransaction,
} from "@/lib/season-review";

/**
 * Grades for the two things a manager actually decides: who he drafted, and
 * who he picked up afterwards.
 *
 * Both halves share one A-to-F vocabulary and one rule — grade against what
 * happened, and refuse to grade when the data cannot say. Thresholds are set
 * from the season's own distribution rather than chosen for how they read, so
 * a C genuinely means "the middle of this league" and not "we had no opinion".
 */

/**
 * What each roster move was actually worth.
 *
 * A transaction log on its own says a manager did something; it does not say
 * whether doing it helped. This grades every move against what followed: the
 * points the player he added went on to put in his starting lineup, less the
 * points the player he dropped went on to put in somebody else's.
 *
 * ## Why this is computed from weekly rosters, not from dates
 *
 * Transactions carry ISO dates and lineups carry week numbers, and nothing in
 * the datasets maps between the two — there is no fixture calendar in the
 * repository and inventing one would be guesswork of exactly the kind the rest
 * of this namespace refuses.
 *
 * It turns out no calendar is needed. `lineups.json` captures the whole roster
 * every week, bench and IR included, so the weeks a player sat on a manager's
 * roster are a matter of record. Those weeks form contiguous runs, one per
 * spell at the club, and the nth add in date order is the nth spell that did
 * not begin on the opening week. Hunter Henry reads `w1-3, w7-8` for Rob:
 * drafted, dropped, re-signed, dropped again, with no date arithmetic anywhere.
 *
 * ## Where it refuses to answer
 *
 * When a player's adds do not reconcile with his runs, the move is returned
 * with a null grade and a reason. That happens for about one move in fourteen —
 * a player signed and cut inside the same week never appears in a roster
 * snapshot, and six of the twelve logs are known to be missing rows. Guessing
 * which spell such a move belongs to would silently charge a manager for points
 * somebody else's signing earned, so it is left ungraded and says so.
 */

export type Grade = "A" | "B" | "C" | "D" | "F";

export interface GradedMove {
  date: string;
  type: string;
  added: string | null;
  dropped: string | null;
  /** Points the added player scored in this manager's starting lineup. */
  gained: number;
  /** Points the dropped player went on to score in a rival's starting lineup. */
  lost: number;
  /** gained − lost. */
  net: number;
  /** Null when the move could not be reconciled against the weekly rosters. */
  grade: Grade | null;
  /** Why the move could not be graded, when it could not. */
  unresolved?: string;
}

/**
 * Grade boundaries, in net points.
 *
 * Set from the 2026 distribution over all 208 gradeable moves rather than
 * picked for how they read: the deciles came out at roughly −45, −20, 0, +4,
 * +17, +49 and +81, and a fifth of all moves net exactly nothing because the
 * player was signed and never started. Those land on C, which is the honest
 * answer — the move did not matter.
 */
const A_FROM = 50;
const B_FROM = 15;
const C_FROM = -10;
const D_FROM = -35;

export function gradeFromNet(net: number): Grade {
  if (net >= A_FROM) return "A";
  if (net >= B_FROM) return "B";
  if (net > C_FROM) return "C";
  if (net > D_FROM) return "D";
  return "F";
}

type Spell = { from: number; to: number };

/** Contiguous runs of weeks, each one a spell on the roster. */
function spells(weeks: number[]): Spell[] {
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  const out: Spell[] = [];
  for (const week of sorted) {
    const last = out[out.length - 1];
    if (last && week === last.to + 1) last.to = week;
    else out.push({ from: week, to: week });
  }
  return out;
}

interface Index {
  /** player → manager → weeks that manager had him on the roster. */
  rosterWeeks: Map<string, Map<string, number[]>>;
  /** player → every week he was started, by whom, for how many points. */
  startWeeks: Map<string, { week: number; manager: string; points: number | null }[]>;
  lastWeek: number;
}

function indexLineups(lineups: LeagueLineups): Index {
  const rosterWeeks = new Map<string, Map<string, number[]>>();
  const startWeeks = new Map<string, { week: number; manager: string; points: number | null }[]>();
  let lastWeek = lineups.regularSeasonWeeks ?? 0;

  for (const lineup of lineups.lineups) {
    lastWeek = Math.max(lastWeek, lineup.week);

    // Roster presence is bench and IR as well as starters: a player parked on
    // the bench all season was still unavailable to everybody else.
    for (const player of [
      ...lineup.starters,
      ...(lineup.bench ?? []),
      ...(lineup.injuredReserve ?? []),
    ]) {
      let byManager = rosterWeeks.get(player.player);
      if (!byManager) rosterWeeks.set(player.player, (byManager = new Map()));
      const weeks = byManager.get(lineup.manager);
      if (weeks) weeks.push(lineup.week);
      else byManager.set(lineup.manager, [lineup.week]);
    }

    for (const player of lineup.starters) {
      const rows = startWeeks.get(player.player);
      const row = { week: lineup.week, manager: lineup.manager, points: player.points };
      if (rows) rows.push(row);
      else startWeeks.set(player.player, [row]);
    }
  }

  return { rosterWeeks, startWeeks, lastWeek };
}

/**
 * Points scored in a window of weeks.
 *
 * `null` points mean the player had no displayed score — a bye. Adding nothing
 * for that week is the arithmetic those weeks deserve; this is not the forbidden
 * null-as-zero, which is about offering a bye player as a lineup option he never
 * was. He genuinely scored no points, and the sum says so.
 */
function pointsIn(
  rows: { week: number; manager: string; points: number | null }[] | undefined,
  predicate: (row: { week: number; manager: string }) => boolean
): number {
  if (!rows) return 0;
  const total = rows
    .filter(predicate)
    .reduce((sum, row) => sum + (row.points ?? 0), 0);
  return Math.round(total * 100) / 100;
}

/**
 * Every logged move for one manager, newest first, with what it was worth.
 *
 * `transactions` may be the whole league's log or one manager's rows; it is
 * filtered to `slug` either way.
 */
export function gradeManagerMoves(
  slug: string,
  lineups: LeagueLineups | null,
  transactions: LeagueTransactions | ReviewTransaction[] | null
): GradedMove[] {
  if (!lineups) return [];

  const all: ReviewTransaction[] = Array.isArray(transactions)
    ? transactions
    : (transactions?.transactions ?? []);
  const mine = all
    .filter((t) => !("manager" in t) || (t as { manager?: string }).manager === slug)
    .slice()
    // Oldest first, so that the nth add in the log lines up with the nth spell.
    .sort((a, b) => a.date.localeCompare(b.date));

  const { rosterWeeks, startWeeks, lastWeek } = indexLineups(lineups);
  const graded: GradedMove[] = [];

  for (const tx of mine) {
    let gained = 0;
    let lost = 0;
    let unresolved: string | undefined;

    if (tx.added) {
      // A spell opening on the first week came from the draft, not from a
      // signing, so it is not one of the runs an add can refer to.
      const runs = spells(rosterWeeks.get(tx.added)?.get(slug) ?? []).filter(
        (s) => s.from > 1
      );
      const nth = mine.filter((t) => t.added === tx.added).indexOf(tx);
      const run = runs[nth];
      if (!run) {
        unresolved = `${tx.added} never appears on a captured weekly roster for this spell`;
      } else {
        gained = pointsIn(
          startWeeks.get(tx.added),
          (row) => row.manager === slug && row.week >= run.from && row.week <= run.to
        );
      }
    }

    if (!unresolved && tx.dropped) {
      const runs = spells(rosterWeeks.get(tx.dropped)?.get(slug) ?? []);
      const nth = mine.filter((t) => t.dropped === tx.dropped).indexOf(tx);
      const run = runs[nth];
      if (!run) {
        unresolved = `${tx.dropped} never appears on a captured weekly roster for this spell`;
      } else {
        // Only until he comes back: points scored after a re-signing are not
        // points the drop cost.
        const until = runs[nth + 1]?.from ?? lastWeek + 1;
        lost = pointsIn(
          startWeeks.get(tx.dropped),
          (row) => row.manager !== slug && row.week > run.to && row.week < until
        );
      }
    }

    const net = Math.round((gained - lost) * 100) / 100;
    graded.push({
      date: tx.date,
      type: tx.type,
      added: tx.added,
      dropped: tx.dropped,
      gained: unresolved ? 0 : gained,
      lost: unresolved ? 0 : lost,
      net: unresolved ? 0 : net,
      grade: unresolved ? null : gradeFromNet(net),
      ...(unresolved ? { unresolved } : {}),
    });
  }

  return graded.reverse();
}

/** The best and worst graded move of a season, when there is a clear one. */
export function standoutMoves(moves: GradedMove[]): {
  best: GradedMove | null;
  worst: GradedMove | null;
} {
  const scored = moves.filter((m) => m.grade !== null && m.net !== 0);
  if (scored.length === 0) return { best: null, worst: null };
  const byNet = [...scored].sort((a, b) => b.net - a.net);
  const best = byNet[0].net > 0 ? byNet[0] : null;
  const worst = byNet[byNet.length - 1].net < 0 ? byNet[byNet.length - 1] : null;
  return { best, worst };
}

// ── The draft ─────────────────────────────────────────────────────

export interface GradedPick extends LeagueDraftPick {
  /** He was the nth player at this position off the board. */
  takenAtPosition: number;
  /** He finished nth at this position among the players who were drafted. */
  finishedAtPosition: number;
  /** Season total, as captured. */
  fantasyPoints: number;
  /** League-wide finish at the position, including undrafted players. */
  posRank: number;
  /** takenAtPosition − finishedAtPosition. Positive means he beat his slot. */
  delta: number;
  grade: Grade | null;
  unresolved?: string;
  /**
   * The best player at the same position taken in the next ALTERNATIVE_WINDOW
   * picks who outscored him — someone demonstrably still on the board.
   * Absent when nobody in that window did better, which is not an omission:
   * it means the pick was defensible given what was actually there.
   */
  alternative?: PickAlternative;
}

/** A player who was still available and did better. */
export interface PickAlternative {
  player: string;
  /** Overall pick where he actually went. */
  pick: number;
  /** How many picks later than the one being judged. */
  picksLater: number;
  manager: string;
  fantasyPoints: number;
  /** Points he scored above the player actually taken. */
  pointsGained: number;
  finishedAtPosition: number;
}

/**
 * How far past a pick we will look for an alternative. Twelve is one full
 * round in this league, so a player taken inside that window was on the board
 * when the pick was made — this is availability as a matter of record, not an
 * opinion about pre-draft rankings.
 *
 * Keepers are excluded as alternatives: they occupy a pick number but were
 * never available to anybody else.
 *
 * Alternatives are always at the SAME position. Across positions there is no
 * honest comparison to make: a position rank does not translate (TE15 is not
 * "better" than RB19) and raw points do not either, since a quarterback
 * outscores a tight end by construction rather than by merit.
 */
const ALTERNATIVE_WINDOW = 12;

/**
 * Grade boundaries for a pick, in places gained or lost against draft slot.
 *
 * The 2026 board came out symmetric around zero once ranked properly — p25 at
 * −8, p75 at +7, p5 at −29, p95 at +31 — so these cut roughly the best and
 * worst seventh into A and F and leave the middle half on C.
 */
const PICK_A_FROM = 25;
const PICK_B_FROM = 8;
const PICK_C_FROM = -8;
const PICK_D_FROM = -25;

export function gradeFromPickDelta(delta: number): Grade {
  if (delta >= PICK_A_FROM) return "A";
  if (delta >= PICK_B_FROM) return "B";
  if (delta > PICK_C_FROM) return "C";
  if (delta > PICK_D_FROM) return "D";
  return "F";
}

/**
 * Every pick in the draft, graded on where the player finished against where
 * he was taken.
 *
 * ## Why both ranks are taken over the drafted population only
 *
 * The obvious measure — draft order against league-wide finishing rank — is
 * biased, and badly. Finishing rank counts undrafted players, so every manager
 * appears to have drafted worse than he did: the 2026 board showed a negative
 * median at all six positions, −9 at defence and −7 at receiver, purely because
 * waiver-wire finds slot in above drafted players. Ranking both sides over the
 * same population removes it, and the median lands on zero where it belongs.
 *
 * Keepers are graded like anything else and flagged in the data, because
 * keeping the right player is a real decision — but the round a keeper occupies
 * is a league rule rather than a market price, and they do skew positive
 * (a median of +9 against −1 for the rest). Anything presenting a keeper's
 * grade should show that it was a keeper, which is why the flag rides along.
 *
 * A player with no captured finish cannot be graded and says so, rather than
 * being scored as though he finished last: 12 of the 192 picks in 2026 fall
 * outside the captured ranks, and most of them are simply irrelevant rather
 * than disastrous.
 */
export function gradeDraft(
  draft: LeagueDraft | null,
  stats: PlayerSeasonStats | null
): GradedPick[] {
  if (!draft) return [];

  const points = new Map<string, { posRank: number; fantasyPoints: number }>();
  for (const p of stats?.players ?? []) {
    points.set(p.player, { posRank: p.posRank, fantasyPoints: p.fantasyPoints });
  }

  const byPosition = new Map<string, LeagueDraftPick[]>();
  for (const pick of [...draft.picks].sort((a, b) => a.pick - b.pick)) {
    const list = byPosition.get(pick.position);
    if (list) list.push(pick);
    else byPosition.set(pick.position, [pick]);
  }

  const graded: GradedPick[] = [];

  for (const [, taken] of byPosition) {
    const scored = taken.filter((p) => points.has(p.player));
    const finishOrder = [...scored].sort(
      (a, b) => points.get(b.player)!.fantasyPoints - points.get(a.player)!.fantasyPoints
    );
    const finishedAt = new Map(finishOrder.map((p, i) => [p.player, i + 1]));
    const takenAt = new Map(scored.map((p, i) => [p.player, i + 1]));

    for (const pick of taken) {
      const stat = points.get(pick.player);
      if (!stat) {
        graded.push({
          ...pick,
          takenAtPosition: 0,
          finishedAtPosition: 0,
          fantasyPoints: 0,
          posRank: 0,
          delta: 0,
          grade: null,
          unresolved: `${pick.player} finished outside the captured ranks at ${pick.position}`,
        });
        continue;
      }
      const delta = takenAt.get(pick.player)! - finishedAt.get(pick.player)!;
      graded.push({
        ...pick,
        takenAtPosition: takenAt.get(pick.player)!,
        finishedAtPosition: finishedAt.get(pick.player)!,
        fantasyPoints: stat.fantasyPoints,
        posRank: stat.posRank,
        delta,
        grade: gradeFromPickDelta(delta),
      });
    }
  }

  const ordered = graded.sort((a, b) => a.pick - b.pick);
  attachAlternatives(ordered, points);
  return ordered;
}

/**
 * For each graded pick, find the best same-position player taken in the next
 * ALTERNATIVE_WINDOW picks who outscored him.
 *
 * Mutates in place, because every pick needs the finished-position numbers
 * the main pass has already worked out. A pick we could not grade gets no
 * alternative: with no points for the player actually taken there is nothing
 * to compare against, and a guess would read exactly like a finding.
 */
function attachAlternatives(
  picks: GradedPick[],
  points: Map<string, { posRank: number; fantasyPoints: number }>
): void {
  const finishedAt = new Map(picks.map((p) => [p.player, p.finishedAtPosition]));

  for (let i = 0; i < picks.length; i += 1) {
    const pick = picks[i];
    if (pick.grade === null) continue;

    let best: GradedPick | null = null;
    for (let j = i + 1; j < picks.length; j += 1) {
      const later = picks[j];
      if (later.pick - pick.pick > ALTERNATIVE_WINDOW) break;
      if (later.position !== pick.position) continue;
      // A keeper was never on the board. He occupies a slot in the draft
      // order for accounting, but no other manager could have taken him, so
      // offering him as the move that "made more sense" would be fiction.
      if (later.keeper) continue;
      if (!points.has(later.player)) continue;
      if (later.fantasyPoints <= pick.fantasyPoints) continue;
      if (!best || later.fantasyPoints > best.fantasyPoints) best = later;
    }

    if (!best) continue;
    pick.alternative = {
      player: best.player,
      pick: best.pick,
      picksLater: best.pick - pick.pick,
      manager: best.manager,
      fantasyPoints: best.fantasyPoints,
      pointsGained:
        Math.round((best.fantasyPoints - pick.fantasyPoints) * 100) / 100,
      finishedAtPosition: finishedAt.get(best.player) ?? best.finishedAtPosition,
    };
  }
}

/** One manager's graded picks, in draft order. */
export function gradeManagerDraft(
  slug: string,
  draft: LeagueDraft | null,
  stats: PlayerSeasonStats | null
): GradedPick[] {
  return gradeDraft(draft, stats).filter((p) => p.manager === slug);
}

/** The best and worst graded pick of a draft, when there is a clear one. */
export function standoutPicks(picks: GradedPick[]): {
  best: GradedPick | null;
  worst: GradedPick | null;
} {
  const scored = picks.filter((p) => p.grade !== null && p.delta !== 0);
  if (scored.length === 0) return { best: null, worst: null };
  const byDelta = [...scored].sort((a, b) => b.delta - a.delta);
  const best = byDelta[0].delta > 0 ? byDelta[0] : null;
  const worst = byDelta[byDelta.length - 1].delta < 0 ? byDelta[byDelta.length - 1] : null;
  return { best, worst };
}
