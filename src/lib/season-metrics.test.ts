import { describe, it, expect } from "vitest";
import type {
  LineupPlayer,
  ManagerSeason,
  PlayerSeasonStat,
  SeasonReview,
  WeekLineup,
} from "./season-review";
import {
  analyzeLineups,
  computeDraftRetention,
  computeRosterValue,
  computeSeasonMetrics,
  computeTurnover,
  lineupPool,
  optimalLineup,
  ROSTER_SHAPE_2026,
} from "./season-metrics";

import realSeason from "../data/season-reviews/2026/regular-season.json";
import realRob from "../data/season-reviews/2026/managers/rob.json";

// ── Builders ──────────────────────────────────────────────────────

function player(
  name: string,
  position: string,
  points: number | null,
  slot?: string
): LineupPlayer {
  return { player: name, position, points, slot };
}

/** A legal ten-man starting lineup, every player scoring 10. */
function baseStarters(): LineupPlayer[] {
  return [
    player("Q1", "QB", 10, "QB"),
    player("R1", "RB", 10, "RB"),
    player("R2", "RB", 10, "RB"),
    player("W1", "WR", 10, "WR"),
    player("W2", "WR", 10, "WR"),
    player("W3", "WR", 10, "WR"),
    player("T1", "TE", 10, "TE"),
    player("R3", "RB", 10, "FLEX"),
    player("K1", "K", 10, "K"),
    player("D1", "DEF", 10, "DEF"),
  ];
}

function lineup(overrides: Partial<WeekLineup> = {}): WeekLineup {
  return {
    week: 1,
    projected: 100,
    starters: baseStarters(),
    bench: [],
    injuredReserve: [],
    ...overrides,
  };
}

function managerSeason(overrides: Partial<ManagerSeason> = {}): ManagerSeason {
  return {
    season: 2026,
    manager: "test",
    source: "synthetic",
    draft: [],
    roster: [],
    transactions: [],
    lineups: [lineup()],
    ...overrides,
  };
}

/**
 * A four-team league. Four teams means three weekly opponents, which is what
 * the expected-wins divisor has to pick up; hardcoding eleven would pass the
 * twelve-team case and quietly break every other.
 */
function fourTeamReview(): SeasonReview {
  return {
    season: 2026,
    regularSeasonWeeks: 2,
    source: "synthetic",
    standings: [
      { manager: "A", slug: "a", team: "A", rank: 1, wins: 2, losses: 0, ties: 0, pointsFor: 250, pointsAgainst: 150, qualified: true },
      { manager: "B", slug: "b", team: "B", rank: 2, wins: 1, losses: 1, ties: 0, pointsFor: 200, pointsAgainst: 200, qualified: true },
      { manager: "C", slug: "c", team: "C", rank: 3, wins: 1, losses: 1, ties: 0, pointsFor: 180, pointsAgainst: 190, qualified: false },
      { manager: "D", slug: "d", team: "D", rank: 4, wins: 0, losses: 2, ties: 0, pointsFor: 120, pointsAgainst: 210, qualified: false },
    ],
    matchups: [
      { week: 1, manager1: "a", manager2: "d", points1: 130, points2: 60 },
      { week: 1, manager1: "b", manager2: "c", points1: 100, points2: 90 },
      { week: 2, manager1: "a", manager2: "c", points1: 120, points2: 90 },
      { week: 2, manager1: "b", manager2: "d", points1: 100, points2: 60 },
    ],
  };
}

// ── Season metrics ────────────────────────────────────────────────

describe("computeSeasonMetrics", () => {
  it("counts all-play against every other manager each week", () => {
    const m = computeSeasonMetrics(fourTeamReview(), "a");
    // Week 1: 130 beats 100, 90, 60. Week 2: 120 beats 100, 90, 60.
    expect(m?.allPlay).toEqual({
      wins: 6,
      losses: 0,
      ties: 0,
      winEquivalents: 6,
    });
  });

  it("divides expected wins by the weekly opponent count, not a constant", () => {
    const m = computeSeasonMetrics(fourTeamReview(), "a");
    // Six win equivalents over three opponents a week.
    expect(m?.expectedWins).toBe(2);
    expect(m?.luck).toBe(0);
  });

  it("reports a manager who won less than the all-play says as unlucky", () => {
    const m = computeSeasonMetrics(fourTeamReview(), "c");
    // Week 1: 90 beats 60, loses to 130 and 100. Week 2: 90 beats 60, loses to
    // 120 and 100. Two win equivalents over three opponents a week is 0.67
    // expected wins against one actual, so the schedule was mildly kind.
    expect(m?.allPlay.winEquivalents).toBe(2);
    expect(m?.expectedWins).toBe(0.67);
    expect(m?.luck).toBe(0.33);
  });

  it("splits a tie into half a win equivalent for both managers", () => {
    const review = fourTeamReview();
    review.matchups[1] = { week: 1, manager1: "b", manager2: "c", points1: 100, points2: 100 };

    const b = computeSeasonMetrics(review, "b");
    expect(b?.weeks[0].allPlay).toEqual({
      wins: 1,
      losses: 1,
      ties: 1,
      winEquivalents: 1.5,
    });
    expect(b?.weeks[0].result).toBe("T");
  });

  it("gives equal weekly scores the same rank", () => {
    const review = fourTeamReview();
    review.matchups[1] = { week: 1, manager1: "b", manager2: "c", points1: 100, points2: 100 };

    const b = computeSeasonMetrics(review, "b");
    const c = computeSeasonMetrics(review, "c");
    // 130 is first; both 100s are second; 60 is fourth, not third.
    expect(b?.weeks[0].leagueRank).toBe(2);
    expect(c?.weeks[0].leagueRank).toBe(2);
    expect(computeSeasonMetrics(review, "d")?.weeks[0].leagueRank).toBe(4);
  });

  it("ranks points for and points against across the league", () => {
    const m = computeSeasonMetrics(fourTeamReview(), "d");
    expect(m?.pointsForRank).toBe(4);
    // 210 against is the most in the league.
    expect(m?.pointsAgainstRank).toBe(1);
  });

  it("returns null for a manager who did not play that season", () => {
    expect(computeSeasonMetrics(fourTeamReview(), "nobody")).toBeNull();
  });

  it("reports the high and low week and the spread between them", () => {
    const m = computeSeasonMetrics(fourTeamReview(), "a");
    expect(m?.highWeek?.points).toBe(130);
    expect(m?.lowWeek?.points).toBe(120);
    expect(m?.consistency).toBe(5);
  });
});

// ── Optimal lineup ────────────────────────────────────────────────

describe("optimalLineup", () => {
  // What an optimal lineup uniquely determines is the set of players selected
  // and the total they score — not which of them sits in the flex. Swapping a
  // receiver between a WR slot and the flex leaves the total untouched, so any
  // assertion about the individual in that slot is an assertion about a
  // tie-break. These tests pin the position the flex falls to, the players left
  // out, and the score; an earlier version pinned the individual and failed
  // against a lineup that was equally optimal.

  /** The names the optimal lineup actually used. */
  function selected(pool: ReturnType<typeof lineupPool>): Set<string> {
    return new Set((optimalLineup(pool)?.slots ?? []).map((s) => s.player));
  }

  it("returns the slots in the order a real lineup shows them", () => {
    // The optimal lineup is read next to the one that was actually set, so
    // the flex belongs after the tight end as Yahoo renders it, not appended
    // on the end after the defence.
    const best = optimalLineup(
      lineupPool(
        lineup({
          starters: [
            player("Q1", "QB", 10, "QB"),
            player("R1", "RB", 20, "RB"),
            player("R2", "RB", 18, "RB"),
            player("W1", "WR", 9, "WR"),
            player("W2", "WR", 8, "WR"),
            player("W3", "WR", 7, "WR"),
            player("T1", "TE", 6, "TE"),
            player("R3", "RB", 16, "FLEX"),
            player("K1", "K", 2, "K"),
            player("D1", "DEF", 1, "DEF"),
          ],
          bench: [],
        })
      )
    );

    expect(best?.slots.map((s) => s.slot)).toEqual([
      "QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX", "K", "DEF",
    ]);
  });

  it("gives the flex to a running back when the backs are deepest", () => {
    const pool = lineupPool(
      lineup({
        starters: [
          player("Q1", "QB", 10, "QB"),
          player("R1", "RB", 20, "RB"),
          player("R2", "RB", 18, "RB"),
          player("W1", "WR", 5, "WR"),
          player("W2", "WR", 4, "WR"),
          player("W3", "WR", 3, "WR"),
          player("T1", "TE", 2, "TE"),
          player("R3", "RB", 16, "FLEX"),
          player("K1", "K", 1, "K"),
          player("D1", "DEF", 1, "DEF"),
        ],
        bench: [player("W4", "WR", 1, "BN")],
      })
    );

    const best = optimalLineup(pool);
    expect(best?.slots.find((s) => s.slot === "FLEX")?.position).toBe("RB");
    expect(best?.total).toBe(80);
    expect(selected(pool).has("W4")).toBe(false);
  });

  it("gives the flex to a receiver when the receivers are deepest", () => {
    const pool = lineupPool(
      lineup({
        starters: [
          player("Q1", "QB", 10, "QB"),
          player("R1", "RB", 5, "RB"),
          player("R2", "RB", 4, "RB"),
          player("W1", "WR", 20, "WR"),
          player("W2", "WR", 19, "WR"),
          player("W3", "WR", 18, "WR"),
          player("T1", "TE", 2, "TE"),
          player("R3", "RB", 3, "FLEX"),
          player("K1", "K", 1, "K"),
          player("D1", "DEF", 1, "DEF"),
        ],
        bench: [player("W4", "WR", 17, "BN")],
      })
    );

    const best = optimalLineup(pool);
    expect(best?.slots.find((s) => s.slot === "FLEX")?.position).toBe("WR");
    expect(best?.total).toBe(97);
    // All four receivers play; the spare back is the one who sits.
    expect(selected(pool).has("R3")).toBe(false);
  });

  it("gives the flex to a second tight end when that is the best spare", () => {
    const pool = lineupPool(
      lineup({
        starters: [
          player("Q1", "QB", 10, "QB"),
          player("R1", "RB", 5, "RB"),
          player("R2", "RB", 4, "RB"),
          player("W1", "WR", 6, "WR"),
          player("W2", "WR", 5, "WR"),
          player("W3", "WR", 4, "WR"),
          player("T1", "TE", 20, "TE"),
          player("R3", "RB", 3, "FLEX"),
          player("K1", "K", 1, "K"),
          player("D1", "DEF", 1, "DEF"),
        ],
        bench: [player("T2", "TE", 19, "BN")],
      })
    );

    const best = optimalLineup(pool);
    expect(best?.slots.find((s) => s.slot === "FLEX")?.position).toBe("TE");
    expect(best?.total).toBe(75);
    // Both tight ends are in: one at TE, the other at flex.
    expect(selected(pool).has("T1")).toBe(true);
    expect(selected(pool).has("T2")).toBe(true);
  });


  it("never puts a kicker or defense in the flex", () => {
    const pool = lineupPool(
      lineup({
        bench: [player("K2", "K", 50, "BN"), player("D2", "DEF", 50, "BN")],
      })
    );
    const flex = optimalLineup(pool)?.slots.find((s) => s.slot === "FLEX");
    expect(["RB", "WR", "TE"]).toContain(flex?.position);
  });

  it("excludes a player with no displayed score rather than valuing him at zero", () => {
    // A bye-week player must not appear in the pool at all. Scoring him as 0
    // would make him a startable option that happened to score nothing.
    const pool = lineupPool(
      lineup({ bench: [player("Bye", "WR", null, "BN")] })
    );
    expect(pool.find((c) => c.player === "Bye")).toBeUndefined();
  });

  it("keeps a displayed zero, which is a real result", () => {
    const pool = lineupPool(
      lineup({ bench: [player("Blanked", "WR", 0, "BN")] })
    );
    expect(pool.find((c) => c.player === "Blanked")?.points).toBe(0);
  });

  it("excludes injured reserve from the pool", () => {
    const pool = lineupPool(
      lineup({ injuredReserve: [player("Hurt", "RB", 99, "IR")] })
    );
    expect(pool.find((c) => c.player === "Hurt")).toBeUndefined();
  });

  it("does not select the same player twice", () => {
    const pool = lineupPool(
      lineup({ bench: [player("R1", "RB", 99, "BN")] })
    );
    const best = optimalLineup(pool);
    const names = best?.slots.map((s) => s.player) ?? [];
    expect(new Set(names).size).toBe(names.length);
    // The duplicate entry is dropped, so the 99 never enters the lineup.
    expect(best?.total).toBe(100);
  });

  it("starts the least bad option when a required position scores negative", () => {
    const starters = baseStarters();
    starters[9] = player("D1", "DEF", -5, "DEF");
    const pool = lineupPool(
      lineup({ starters, bench: [player("D2", "DEF", -2, "BN")] })
    );
    const best = optimalLineup(pool);
    expect(best?.slots.find((s) => s.slot === "DEF")?.player).toBe("D2");
    expect(best?.total).toBe(88);
  });

  it("returns null when the pool cannot field a legal lineup", () => {
    const pool = lineupPool(
      lineup({ starters: baseStarters().slice(0, 5), bench: [] })
    );
    expect(optimalLineup(pool)).toBeNull();
  });

  it("reads multi-eligibility as the first listed position", () => {
    const pool = lineupPool(
      lineup({ bench: [player("Flexy", "WR,RB", 40, "BN")] })
    );
    expect(pool.find((c) => c.player === "Flexy")?.position).toBe("WR");
  });

  it("honours a shape with no flex slot", () => {
    const pool = lineupPool(lineup());
    const noFlex = optimalLineup(pool, {
      base: ROSTER_SHAPE_2026.base,
      flex: { positions: [], count: 0 },
    });
    expect(noFlex?.slots).toHaveLength(9);
    expect(noFlex?.total).toBe(90);
  });
});

// ── Lineup analysis ───────────────────────────────────────────────

describe("analyzeLineups", () => {
  it("measures bench points as optimal minus actual, not the bench total", () => {
    const manager = managerSeason({
      lineups: [
        lineup({
          bench: [
            player("R4", "RB", 30, "BN"),
            player("W4", "WR", 25, "BN"),
            player("T2", "TE", 20, "BN"),
          ],
        }),
      ],
    });

    const result = analyzeLineups(manager, [{ week: 1, opponentPoints: 90 }]);
    // Actual 100. The optimal lineup promotes all three bench players into the
    // slots they fit and demotes three ten-pointers, reaching 145. The bench
    // held 75 points but each one displaces a starter who was already scoring
    // ten, so the gain is 45, not 75 — which is the whole reason this is
    // measured as optimal minus actual rather than as a bench total.
    expect(result.weeks[0].actual).toBe(100);
    expect(result.weeks[0].optimal).toBe(145);
    expect(result.weeks[0].pointsLeftOnBench).toBe(45);
    expect(result.weeks[0].efficiency).toBe(0.69);
  });

  it("flags a loss the optimal lineup would have won", () => {
    const manager = managerSeason({
      lineups: [lineup({ bench: [player("R4", "RB", 30, "BN")] })],
    });
    const result = analyzeLineups(manager, [{ week: 1, opponentPoints: 110 }]);
    expect(result.weeks[0].flippable).toBe(true);
    expect(result.flippableLosses).toEqual([1]);
  });

  it("does not flag a loss the optimal lineup would only have tied", () => {
    const manager = managerSeason({
      lineups: [lineup({ bench: [player("R4", "RB", 30, "BN")] })],
    });
    // Optimal is 120 exactly. A tie is not a win.
    const result = analyzeLineups(manager, [{ week: 1, opponentPoints: 120 }]);
    expect(result.weeks[0].flippable).toBe(false);
    expect(result.flippableLosses).toEqual([]);
  });

  it("does not flag a win as flippable", () => {
    const manager = managerSeason({
      lineups: [lineup({ bench: [player("R4", "RB", 30, "BN")] })],
    });
    const result = analyzeLineups(manager, [{ week: 1, opponentPoints: 50 }]);
    expect(result.weeks[0].flippable).toBe(false);
  });

  it("measures what the benched quarterback would have added", () => {
    const manager = managerSeason({
      lineups: [lineup({ bench: [player("Q2", "QB", 40, "BN")] })],
    });
    const result = analyzeLineups(manager, [{ week: 1, opponentPoints: 90 }]);
    expect(result.weeks[0].startedQb?.player).toBe("Q1");
    expect(result.weeks[0].bestQb?.player).toBe("Q2");
    expect(result.weeks[0].qbDelta).toBe(30);
    expect(result.qbDeltaTotal).toBe(30);
  });

  it("reports no quarterback cost when the right one started", () => {
    const result = analyzeLineups(managerSeason(), [
      { week: 1, opponentPoints: 90 },
    ]);
    expect(result.weeks[0].qbDelta).toBe(0);
  });

  it("withholds a season total when any week could not be solved", () => {
    const manager = managerSeason({
      lineups: [
        lineup({ week: 1 }),
        lineup({ week: 2, starters: baseStarters().slice(0, 4) }),
      ],
    });
    const result = analyzeLineups(manager, []);
    expect(result.weeks[1].optimal).toBeNull();
    expect(result.totalOptimal).toBeNull();
    expect(result.efficiency).toBeNull();
    expect(result.totalPointsLeftOnBench).toBeNull();
  });
});

// ── Draft and turnover ────────────────────────────────────────────

describe("computeDraftRetention", () => {
  it("counts keepers separately from picks that were actually made", () => {
    const manager = managerSeason({
      draft: [
        { round: 1, pick: 4, player: "Kept", position: "RB", keeper: true },
        { round: 2, pick: 21, player: "Gone", position: "WR", keeper: false },
        { round: 3, pick: 28, player: "Held", position: "TE", keeper: false },
      ],
      roster: [
        { player: "Kept", position: "RB", slot: "RB" },
        { player: "Held", position: "TE", slot: "TE" },
      ],
    });

    const retention = computeDraftRetention(manager);
    expect(retention).toMatchObject({
      drafted: 3,
      retained: 2,
      keepers: 1,
      keepersRetained: 1,
      retentionRate: 0.67,
    });
  });

  it("returns null when no draft was transcribed", () => {
    expect(computeDraftRetention(managerSeason())).toBeNull();
  });
});

describe("computeTurnover", () => {
  it("counts adds and drops without assuming every row is both", () => {
    const manager = managerSeason({
      transactions: [
        { date: "2026-12-09", added: "In", dropped: "Out", type: "FA" },
        { date: "2026-11-12", added: null, dropped: "Cut", type: "Drop" },
        { date: "2026-10-02", added: "Claimed", dropped: null, type: "Waiver" },
      ],
      roster: [{ player: "In", position: "RB", slot: "BN" }],
    });

    expect(computeTurnover(manager)).toEqual({
      loggedMoves: 3,
      adds: 2,
      drops: 2,
      waiverClaims: 1,
      freeAgentAdds: 1,
      addsRetained: 1,
    });
  });
});

// ── Committed data ────────────────────────────────────────────────

describe("the committed 2026 data", () => {
  const review = realSeason as SeasonReview;
  const rob = realRob as ManagerSeason;

  it("has a standings row that reconciles to the matchups for every manager", () => {
    for (const standing of review.standings) {
      const games = review.matchups
        .filter((m) => m.manager1 === standing.slug || m.manager2 === standing.slug)
        .map((m) =>
          m.manager1 === standing.slug
            ? { pf: m.points1, pa: m.points2 }
            : { pf: m.points2, pa: m.points1 }
        );

      expect(games, `${standing.manager} game count`).toHaveLength(
        review.regularSeasonWeeks
      );
      expect(games.filter((g) => g.pf > g.pa).length, `${standing.manager} wins`).toBe(
        standing.wins
      );
      expect(games.filter((g) => g.pf < g.pa).length, `${standing.manager} losses`).toBe(
        standing.losses
      );
      expect(
        games.reduce((s, g) => s + g.pf, 0),
        `${standing.manager} points for`
      ).toBeCloseTo(standing.pointsFor, 2);
      expect(
        games.reduce((s, g) => s + g.pa, 0),
        `${standing.manager} points against`
      ).toBeCloseTo(standing.pointsAgainst, 2);
    }
  });

  it("gives Rob a starting total each week that equals his official score", () => {
    const metrics = computeSeasonMetrics(review, "rob");
    expect(metrics).not.toBeNull();

    for (const lineup of rob.lineups) {
      const starterTotal = lineup.starters.reduce((s, p) => s + (p.points ?? 0), 0);
      const official = metrics?.weeks.find((w) => w.week === lineup.week)?.points;
      expect(starterTotal, `week ${lineup.week}`).toBeCloseTo(official as number, 2);
    }
  });

  it("solves an optimal lineup for every week Rob played", () => {
    const analysis = analyzeLineups(
      rob,
      (computeSeasonMetrics(review, "rob")?.weeks ?? []).map((w) => ({
        week: w.week,
        opponentPoints: w.opponentPoints,
      }))
    );
    expect(analysis.weeks).toHaveLength(14);
    expect(analysis.weeks.every((w) => w.optimal !== null)).toBe(true);
    expect(analysis.efficiency).not.toBeNull();
  });
});

// ── Roster value ──────────────────────────────────────────────────

function stat(
  player: string,
  position: string,
  posRank: number,
  fantasyPoints: number
): [string, PlayerSeasonStat] {
  return [
    player,
    { player, position, nflTeam: "XX", posRank, fantasyPoints, rosteredBy: "test" },
  ];
}

describe("computeRosterValue", () => {
  const roster = [
    { player: "Q1", position: "QB", slot: "QB" },
    { player: "D1", position: "DEF", slot: "DEF" },
    { player: "K1", position: "K", slot: "K" },
    { player: "R1", position: "RB", slot: "RB" },
    { player: "W1", position: "WR", slot: "WR" },
    { player: "Unknown", position: "TE", slot: "BN" },
  ];

  const stats = new Map<string, PlayerSeasonStat>([
    stat("Q1", "QB", 2, 637.33),
    stat("D1", "DEF", 1, 137),
    stat("K1", "K", 15, 115),
    stat("R1", "RB", 19, 267.3),
    stat("W1", "WR", 23, 187.8),
  ]);

  it("reports the best finish at each skill position separately", () => {
    // Never one cross-position number: TE15 outranks RB19 on paper while
    // scoring less than half as much, so collapsing them invents a fact.
    const value = computeRosterValue(managerSeason({ roster }), stats);
    expect(value?.bestSkill.map((r) => `${r.position}${r.posRank}`)).toEqual([
      "RB19",
      "WR23",
    ]);
  });

  it("ranks the top skill scorer by points, which do compare", () => {
    const value = computeRosterValue(managerSeason({ roster }), stats);
    expect(value?.topScoringSkill?.player).toBe("R1");
    expect(value?.topScoringSkill?.fantasyPoints).toBe(267.3);
  });

  it("counts only top-of-league finishes as startable", () => {
    // QB2 and DEF1 clear the bar; RB19 and WR23 do not.
    const value = computeRosterValue(managerSeason({ roster }), stats);
    expect(value?.startable.map((r) => r.player)).toEqual(["D1", "Q1"]);
  });

  it("takes the league size for the startable bar", () => {
    const value = computeRosterValue(managerSeason({ roster }), stats, 20);
    expect(value?.startable.map((r) => r.player)).toEqual([
      "D1",
      "Q1",
      "K1",
      "R1",
    ]);
  });

  it("groups by position in roster order", () => {
    const value = computeRosterValue(managerSeason({ roster }), stats);
    expect(value?.byPosition.map((g) => g.position)).toEqual([
      "QB",
      "RB",
      "WR",
      "TE",
      "K",
      "DEF",
    ]);
  });

  it("returns null for a manager with no transcribed roster", () => {
    expect(computeRosterValue(managerSeason(), stats)).toBeNull();
  });
});

describe("computeDraftRetention with season finishes", () => {
  const manager = managerSeason({
    draft: [
      { round: 1, pick: 1, player: "R1", position: "RB", keeper: false },
      { round: 2, pick: 2, player: "Unknown", position: "WR", keeper: false },
    ],
    roster: [{ player: "R1", position: "RB", slot: "RB" }],
  });

  it("carries the finish when it is known", () => {
    const retention = computeDraftRetention(
      manager,
      new Map([stat("R1", "RB", 19, 267.3)])
    );
    expect(retention?.rows[0]).toMatchObject({ posRank: 19, fantasyPoints: 267.3 });
  });

  it("leaves an unknown finish null rather than zero", () => {
    const retention = computeDraftRetention(
      manager,
      new Map([stat("R1", "RB", 19, 267.3)])
    );
    expect(retention?.rows[1].posRank).toBeNull();
    expect(retention?.rows[1].fantasyPoints).toBeNull();
  });

  it("works with no finish data at all", () => {
    const retention = computeDraftRetention(manager);
    expect(retention?.rows.every((r) => r.posRank === null)).toBe(true);
  });
});
