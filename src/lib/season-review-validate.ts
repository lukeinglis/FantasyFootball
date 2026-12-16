import type {
  LeagueDraft,
  LeagueLineups,
  LeagueTransactions,
  ManagerSeason,
  PlayerSeasonStats,
  SeasonReview,
  WeekLineup,
} from "@/lib/season-review";
import { ROSTER_SHAPE_2026 } from "@/lib/season-metrics";
import type { RosterShape } from "@/lib/season-metrics";

/**
 * Reconciliation for hand-entered season data.
 *
 * Yahoo's API is closed to this league, so every figure in a season review is
 * typed in from a screenshot. The failure mode is not an outage, it is a
 * transposed digit that nothing catches and the site then repeats as fact for
 * years. These checks are the substitute for an import: they assert that the
 * dataset agrees with itself, which a typo generally does not.
 *
 * The same function backs the CLI (`scripts/validate-season-review.ts`) and a
 * unit test over the committed data, so a bad edit fails `npm test` rather than
 * waiting for someone to remember to run a script.
 */

export interface ValidationIssue {
  /** Where the problem is, e.g. "standings[rob]" or "rob/lineups/week 3". */
  where: string;
  message: string;
}

/** Points compared to the cent; anything looser hides real transcription slips. */
const EPSILON = 0.011;

function closeEnough(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPSILON;
}

function slotRequirements(shape: RosterShape): Map<string, number> {
  const required = new Map<string, number>();
  for (const { position, count } of shape.base) {
    required.set(position, count);
  }
  if (shape.flex.count > 0) required.set("FLEX", shape.flex.count);
  return required;
}

function legalPositionsForSlot(slot: string, shape: RosterShape): string[] {
  if (slot === "FLEX") return shape.flex.positions;
  return [slot];
}

function validateLineup(
  manager: string,
  lineup: WeekLineup,
  officialScore: number | undefined,
  shape: RosterShape,
  issues: ValidationIssue[]
): void {
  const where = `${manager}/lineups/week ${lineup.week}`;

  // Slot shape. A week transcribed with two tight ends in the starting lineup
  // is a transcription error, not a league that changed its settings midseason.
  const required = slotRequirements(shape);
  const counts = new Map<string, number>();
  for (const s of lineup.starters) {
    const slot = s.slot ?? "(none)";
    counts.set(slot, (counts.get(slot) ?? 0) + 1);
  }
  for (const [slot, count] of required) {
    const actual = counts.get(slot) ?? 0;
    if (actual !== count) {
      issues.push({
        where,
        message: `expected ${count} ${slot} starter(s), found ${actual}`,
      });
    }
  }
  for (const slot of counts.keys()) {
    if (!required.has(slot)) {
      issues.push({ where, message: `unexpected starting slot "${slot}"` });
    }
  }

  // Position legality for each filled slot.
  for (const s of lineup.starters) {
    if (!s.slot) continue;
    const legal = legalPositionsForSlot(s.slot, shape);
    const position = s.position.split(",")[0].trim().toUpperCase();
    if (legal.length > 0 && !legal.includes(position)) {
      issues.push({
        where,
        message: `${s.player} (${s.position}) cannot start at ${s.slot}`,
      });
    }
  }

  // One appearance per player per week, across every list.
  const everyone = [
    ...lineup.starters,
    ...lineup.bench,
    ...lineup.injuredReserve,
  ];
  const seen = new Set<string>();
  for (const p of everyone) {
    if (seen.has(p.player)) {
      issues.push({ where, message: `${p.player} appears more than once` });
    }
    seen.add(p.player);
  }

  // A starter with no displayed score is suspicious: a player in the lineup
  // scored something, even if that something was zero. On the bench a null is
  // ordinary — that is a bye.
  for (const s of lineup.starters) {
    if (s.points === null) {
      issues.push({
        where,
        message: `starter ${s.player} has no displayed score; a started player should have one, even zero`,
      });
    }
  }

  // The sum of the starters is the official score, and this is the check that
  // catches a mistyped player total: it has to land on a number Yahoo already
  // published.
  const starterTotal = lineup.starters.reduce((sum, p) => sum + (p.points ?? 0), 0);
  if (officialScore === undefined) {
    issues.push({ where, message: "no matchup found for this week" });
  } else if (!closeEnough(starterTotal, officialScore)) {
    issues.push({
      where,
      message: `starters total ${starterTotal.toFixed(2)} but the matchup says ${officialScore.toFixed(2)}`,
    });
  }
}

export function validateSeasonReview(
  review: SeasonReview,
  managers: ManagerSeason[] = [],
  shape: RosterShape = ROSTER_SHAPE_2026,
  playerStats: PlayerSeasonStats | null = null,
  draft: LeagueDraft | null = null,
  transactions: LeagueTransactions | null = null,
  lineups: LeagueLineups | null = null
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const slugs = new Set(review.standings.map((s) => s.slug));

  // Every matchup names managers the standings know about.
  for (const m of review.matchups) {
    for (const slug of [m.manager1, m.manager2]) {
      if (!slugs.has(slug)) {
        issues.push({
          where: `matchups/week ${m.week}`,
          message: `unknown manager "${slug}"`,
        });
      }
    }
    if (m.manager1 === m.manager2) {
      issues.push({
        where: `matchups/week ${m.week}`,
        message: `${m.manager1} is playing himself`,
      });
    }
  }

  // Ranks are a permutation of 1..N.
  const ranks = [...review.standings.map((s) => s.rank)].sort((a, b) => a - b);
  const expectedRanks = review.standings.map((_, i) => i + 1);
  if (ranks.join(",") !== expectedRanks.join(",")) {
    issues.push({
      where: "standings",
      message: `ranks are ${ranks.join(", ")}; expected 1 through ${review.standings.length}`,
    });
  }

  // Each standings row has to be the sum of that manager's matchups. This is
  // the load-bearing check: it ties two independently transcribed parts of the
  // file to each other.
  for (const standing of review.standings) {
    const where = `standings[${standing.slug}]`;
    const games = review.matchups
      .filter((m) => m.manager1 === standing.slug || m.manager2 === standing.slug)
      .map((m) =>
        m.manager1 === standing.slug
          ? { week: m.week, pf: m.points1, pa: m.points2 }
          : { week: m.week, pf: m.points2, pa: m.points1 }
      );

    if (games.length !== review.regularSeasonWeeks) {
      issues.push({
        where,
        message: `played ${games.length} games, expected ${review.regularSeasonWeeks}`,
      });
    }

    const weeksPlayed = games.map((g) => g.week);
    const duplicateWeeks = weeksPlayed.filter(
      (w, i) => weeksPlayed.indexOf(w) !== i
    );
    if (duplicateWeeks.length > 0) {
      issues.push({
        where,
        message: `plays twice in week ${[...new Set(duplicateWeeks)].join(", ")}`,
      });
    }

    const wins = games.filter((g) => g.pf > g.pa).length;
    const losses = games.filter((g) => g.pf < g.pa).length;
    const ties = games.filter((g) => g.pf === g.pa).length;
    const pf = games.reduce((s, g) => s + g.pf, 0);
    const pa = games.reduce((s, g) => s + g.pa, 0);

    if (wins !== standing.wins || losses !== standing.losses || ties !== standing.ties) {
      issues.push({
        where,
        message: `matchups say ${wins}-${losses}-${ties}, standings say ${standing.wins}-${standing.losses}-${standing.ties}`,
      });
    }
    if (!closeEnough(pf, standing.pointsFor)) {
      issues.push({
        where,
        message: `matchups total ${pf.toFixed(2)} for, standings say ${standing.pointsFor.toFixed(2)}`,
      });
    }
    if (!closeEnough(pa, standing.pointsAgainst)) {
      issues.push({
        where,
        message: `matchups total ${pa.toFixed(2)} against, standings say ${standing.pointsAgainst.toFixed(2)}`,
      });
    }
  }

  // Per-manager detail files.
  for (const manager of managers) {
    const slug = manager.manager;
    const where = `${slug}`;

    if (!slugs.has(slug)) {
      issues.push({
        where,
        message: `manager "${slug}" is not in the standings for this season`,
      });
      continue;
    }

    if (manager.season !== review.season) {
      issues.push({
        where,
        message: `season is ${manager.season} but the review is ${review.season}`,
      });
    }

    const officialByWeek = new Map<number, number>();
    for (const m of review.matchups) {
      if (m.manager1 === slug) officialByWeek.set(m.week, m.points1);
      else if (m.manager2 === slug) officialByWeek.set(m.week, m.points2);
    }

    const weeks = manager.lineups.map((l) => l.week);
    const duplicates = weeks.filter((w, i) => weeks.indexOf(w) !== i);
    if (duplicates.length > 0) {
      issues.push({
        where: `${slug}/lineups`,
        message: `week ${[...new Set(duplicates)].join(", ")} appears more than once`,
      });
    }

    for (const lineup of manager.lineups) {
      validateLineup(slug, lineup, officialByWeek.get(lineup.week), shape, issues);
    }

    // Draft picks are unique and ordered sensibly.
    const picks = manager.draft.map((p) => p.pick);
    const duplicatePicks = picks.filter((p, i) => picks.indexOf(p) !== i);
    if (duplicatePicks.length > 0) {
      issues.push({
        where: `${slug}/draft`,
        message: `pick ${[...new Set(duplicatePicks)].join(", ")} appears more than once`,
      });
    }
    for (const p of manager.draft) {
      if (p.round < 1 || p.pick < 1) {
        issues.push({
          where: `${slug}/draft`,
          message: `${p.player} has a non-positive round or pick`,
        });
      }
    }

    // Transactions: a row has to do something, and its date has to be a date.
    for (const [i, t] of manager.transactions.entries()) {
      if (t.added === null && t.dropped === null) {
        issues.push({
          where: `${slug}/transactions[${i}]`,
          message: "row adds and drops nobody",
        });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date) || Number.isNaN(Date.parse(t.date))) {
        issues.push({
          where: `${slug}/transactions[${i}]`,
          message: `"${t.date}" is not an ISO date`,
        });
      }
    }

    // Roster players appear once.
    const rosterNames = manager.roster.map((r) => r.player);
    const duplicateRoster = rosterNames.filter(
      (n, i) => rosterNames.indexOf(n) !== i
    );
    if (duplicateRoster.length > 0) {
      issues.push({
        where: `${slug}/roster`,
        message: `${[...new Set(duplicateRoster)].join(", ")} appears more than once`,
      });
    }
  }

  // Player season finishes, where supplied. Coverage is allowed to be partial
  // — the point of this file is that an unknown finish stays unknown — so the
  // checks are about the rows that are present being sane, not about there
  // being enough of them.
  if (playerStats) {
    if (playerStats.season !== review.season) {
      issues.push({
        where: "player-season-stats",
        message: `season is ${playerStats.season} but the review is ${review.season}`,
      });
    }

    const names = playerStats.players.map((p) => p.player);
    const duplicateNames = names.filter((n, i) => names.indexOf(n) !== i);
    if (duplicateNames.length > 0) {
      issues.push({
        where: "player-season-stats",
        message: `${[...new Set(duplicateNames)].join(", ")} appears more than once`,
      });
    }

    for (const p of playerStats.players) {
      const where = `player-season-stats[${p.player}]`;
      if (!Number.isInteger(p.posRank) || p.posRank < 1) {
        issues.push({ where, message: `position rank ${p.posRank} is not a rank` });
      }
      if (!Number.isFinite(p.fantasyPoints)) {
        issues.push({ where, message: "fantasy points is not a number" });
      }
      if (p.rosteredBy !== null && !slugs.has(p.rosteredBy)) {
        issues.push({
          where,
          message: `rostered by unknown manager "${p.rosteredBy}"`,
        });
      }
    }

    // Position ranks must be unique and must order the points. Reading a rank
    // or a score off a screenshot is where this data goes wrong, and a rank
    // whose points beat the rank above it is exactly what a misread looks
    // like — no other check in this file would catch it.
    const positions = [...new Set(playerStats.players.map((p) => p.position))];
    for (const position of positions) {
      const rows = playerStats.players
        .filter((p) => p.position === position)
        .sort((a, b) => a.posRank - b.posRank);

      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const prev = rows[i - 1];
        if (prev && prev.posRank === row.posRank) {
          issues.push({
            where: `player-season-stats[${position}]`,
            message: `rank ${row.posRank} is used by both ${prev.player} and ${row.player}`,
          });
        }
        if (prev && row.fantasyPoints > prev.fantasyPoints + EPSILON) {
          issues.push({
            where: `player-season-stats[${row.player}]`,
            message:
              `ranked ${row.posRank} behind ${prev.player} (${prev.posRank}) ` +
              `but scored more: ${row.fantasyPoints} > ${prev.fantasyPoints}`,
          });
        }
      }
    }

    // Roster sizes derived from the ownership column. A league this size runs
    // 16-man rosters plus an injured-reserve slot, so anything outside 15-18
    // means a player was attributed to the wrong team or missed entirely.
    const owned = new Map<string, number>();
    for (const p of playerStats.players) {
      if (p.rosteredBy) {
        owned.set(p.rosteredBy, (owned.get(p.rosteredBy) ?? 0) + 1);
      }
    }
    if (owned.size > 0) {
      for (const slug of slugs) {
        const count = owned.get(slug) ?? 0;
        if (count === 0) {
          issues.push({
            where: "player-season-stats",
            message: `${slug} holds no players; the ownership column is incomplete`,
          });
        } else if (count < 15 || count > 18) {
          issues.push({
            where: "player-season-stats",
            message: `${slug} holds ${count} players, outside the plausible 15-18`,
          });
        }
      }
    }

    // A player on a manager's transcribed roster who is attributed to somebody
    // else is a transcription slip in one file or the other.
    const byName = new Map(playerStats.players.map((p) => [p.player, p]));
    for (const manager of managers) {
      for (const spot of manager.roster) {
        const stat = byName.get(spot.player);
        if (stat && stat.rosteredBy !== null && stat.rosteredBy !== manager.manager) {
          issues.push({
            where: `player-season-stats[${spot.player}]`,
            message: `is on ${manager.manager}'s roster but attributed to "${stat.rosteredBy}"`,
          });
        }
      }
    }
  }

  // League draft board. The capture is one page, so a missing manager or a
  // repeated pick number means the page was read wrong, not that the draft
  // was odd.
  if (draft) {
    if (draft.season !== review.season) {
      issues.push({
        where: "draft",
        message: `season is ${draft.season} but the review is ${review.season}`,
      });
    }

    const picksPerManager = new Map<string, number>();
    const seenPick = new Map<number, string>();
    const seenPlayer = new Map<string, string>();

    for (const p of draft.picks) {
      const where = `draft[R${p.round}P${p.pick} ${p.player}]`;
      if (!slugs.has(p.manager)) {
        issues.push({ where, message: `unknown manager "${p.manager}"` });
      }
      if (!Number.isInteger(p.round) || p.round < 1) {
        issues.push({ where, message: `round ${p.round} is not a round` });
      }
      if (!Number.isInteger(p.pick) || p.pick < 1) {
        issues.push({ where, message: `pick ${p.pick} is not a pick` });
      }
      const clash = seenPick.get(p.pick);
      if (clash) {
        issues.push({ where, message: `pick ${p.pick} already used by ${clash}` });
      } else {
        seenPick.set(p.pick, p.player);
      }
      const dupe = seenPlayer.get(p.player);
      if (dupe) {
        issues.push({ where, message: `already drafted at pick ${dupe}` });
      } else {
        seenPlayer.set(p.player, String(p.pick));
      }
      picksPerManager.set(p.manager, (picksPerManager.get(p.manager) ?? 0) + 1);
    }

    // Every manager drafts the same number of times in a snake draft.
    const counts = [...picksPerManager.values()];
    if (counts.length > 0 && new Set(counts).size > 1) {
      const detail = [...picksPerManager.entries()]
        .sort((a, b) => a[1] - b[1])
        .map(([m, n]) => `${m}:${n}`)
        .join(", ");
      issues.push({
        where: "draft",
        message: `managers hold different pick counts (${detail})`,
      });
    }
    for (const slug of slugs) {
      if (!picksPerManager.has(slug)) {
        issues.push({ where: "draft", message: `${slug} has no picks` });
      }
    }
  }

  // League lineups. Unlike the draft and the log, this capture has an exact
  // expected size — every manager played every week — so a gap is a page
  // somebody forgot to screenshot rather than a quirk of the season.
  if (lineups) {
    if (lineups.season !== review.season) {
      issues.push({
        where: "lineups",
        message: `season is ${lineups.season} but the review is ${review.season}`,
      });
    }

    const seen = new Set<string>();
    for (const entry of lineups.lineups) {
      const where = `lineups[${entry.manager} week ${entry.week}]`;
      if (!slugs.has(entry.manager)) {
        issues.push({ where, message: `unknown manager "${entry.manager}"` });
        continue;
      }
      const key = `${entry.week}|${entry.manager}`;
      if (seen.has(key)) {
        issues.push({ where, message: "this team-week is in the file twice" });
      }
      seen.add(key);

      // Reuses the per-manager checks, so the league file is held to exactly
      // the same standard as a hand-written manager file — slot shape,
      // position legality, no duplicate player, no null-scoring starter, and
      // the starters summing to the published matchup score.
      const official = review.matchups.find(
        (m) =>
          m.week === entry.week &&
          (m.manager1 === entry.manager || m.manager2 === entry.manager)
      );
      const officialScore =
        official === undefined
          ? undefined
          : official.manager1 === entry.manager
            ? official.points1
            : official.points2;

      validateLineup(
        entry.manager,
        {
          week: entry.week,
          projected: null,
          starters: entry.starters,
          bench: entry.bench,
          injuredReserve: entry.injuredReserve ?? [],
        },
        officialScore,
        shape,
        issues
      );
    }

    // Every manager, every week. Anything missing is an uncaptured screen.
    for (const slug of slugs) {
      for (let week = 1; week <= lineups.regularSeasonWeeks; week += 1) {
        if (!seen.has(`${week}|${slug}`)) {
          issues.push({
            where: `lineups[${slug} week ${week}]`,
            message: "no lineup for this team-week",
          });
        }
      }
    }

    // A player's position and NFL team should not drift between weeks. When
    // they do it is nearly always two different people typed under one name,
    // or one person typed two ways, and either way a metric that groups by
    // name is about to be wrong.
    const identity = new Map<string, { position: string; nflTeam?: string }>();
    for (const entry of lineups.lineups) {
      const everyone = [
        ...entry.starters,
        ...entry.bench,
        ...(entry.injuredReserve ?? []),
      ];
      for (const p of everyone) {
        const known = identity.get(p.player);
        if (!known) {
          identity.set(p.player, { position: p.position, nflTeam: p.nflTeam });
          continue;
        }
        if (known.position !== p.position) {
          issues.push({
            where: `lineups[${entry.manager} week ${entry.week}]`,
            message: `${p.player} is ${p.position} here but ${known.position} elsewhere`,
          });
        }
        if (known.nflTeam !== p.nflTeam) {
          issues.push({
            where: `lineups[${entry.manager} week ${entry.week}]`,
            message: `${p.player} is on ${p.nflTeam} here but ${known.nflTeam} elsewhere`,
          });
        }
      }
    }

    // Where a manager file holds its own copy of the same weeks, the two were
    // transcribed from different screens and must agree. This is the check
    // that makes the second transcription worth keeping.
    for (const manager of managers) {
      const own = manager.lineups ?? [];
      if (own.length === 0) continue;
      const league = new Map(
        lineups.lineups
          .filter((l) => l.manager === manager.manager)
          .map((l) => [l.week, l])
      );
      for (const week of own) {
        const theirs = league.get(week.week);
        if (!theirs) continue;
        const where = `lineups[${manager.manager} week ${week.week}]`;
        const render = (p: { player: string; points: number | null }) =>
          `${p.player} ${p.points === null ? "–" : p.points.toFixed(2)}`;
        const pairs: [string, typeof week.starters, typeof theirs.starters][] = [
          ["starters", week.starters, theirs.starters],
          ["bench", week.bench, theirs.bench],
          ["injuredReserve", week.injuredReserve, theirs.injuredReserve ?? []],
        ];
        for (const [list, mine, other] of pairs) {
          const a = mine.map(render).join(", ");
          const b = other.map(render).join(", ");
          if (a !== b) {
            issues.push({
              where,
              message: `${list} disagree with ${manager.manager}.json: "${a}" vs "${b}"`,
            });
          }
        }
      }
    }
  }

  // League transaction log.
  if (transactions) {
    if (transactions.season !== review.season) {
      issues.push({
        where: "transactions",
        message: `season is ${transactions.season} but the review is ${review.season}`,
      });
    }
    for (const tx of transactions.transactions) {
      const where = `transactions[${tx.date} ${tx.manager}]`;
      if (!slugs.has(tx.manager)) {
        issues.push({ where, message: `unknown manager "${tx.manager}"` });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tx.date)) {
        issues.push({ where, message: `date "${tx.date}" is not ISO yyyy-mm-dd` });
      }
      if (!tx.added && !tx.dropped) {
        issues.push({ where, message: "adds nobody and drops nobody" });
      }
    }

    // Reconcile the log against the rosters it implies. A player a manager
    // acquired more often than he released must still be on his roster; if he
    // is not, a release is missing from the capture. This is the check that
    // catches a page of the log that was never screenshotted, which nothing
    // else here would notice.
    if (playerStats) {
      const skip = new Set(
        (transactions.knownIncomplete ?? []).map((k) => k.manager)
      );
      const rostered = new Map<string, Set<string>>();
      for (const p of playerStats.players) {
        if (!p.rosteredBy) continue;
        const set = rostered.get(p.rosteredBy) ?? new Set<string>();
        set.add(p.player);
        rostered.set(p.rosteredBy, set);
      }

      const net = new Map<string, Map<string, number>>();
      for (const tx of transactions.transactions) {
        const forManager = net.get(tx.manager) ?? new Map<string, number>();
        if (tx.added) {
          forManager.set(tx.added, (forManager.get(tx.added) ?? 0) + 1);
        }
        if (tx.dropped) {
          forManager.set(tx.dropped, (forManager.get(tx.dropped) ?? 0) - 1);
        }
        net.set(tx.manager, forManager);
      }

      for (const [manager, counts] of net) {
        if (skip.has(manager) || !rostered.has(manager)) continue;
        for (const [player, count] of counts) {
          if (count > 0 && !rostered.get(manager)?.has(player)) {
            issues.push({
              where: `transactions[${manager}]`,
              message:
                `${player} was acquired and never released, but is not on ` +
                `the final roster — a move is missing from the log`,
            });
          }
        }
      }
    }
  }

  return issues;
}
