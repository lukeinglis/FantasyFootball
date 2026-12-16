import { describe, it, expect } from "vitest";
import {
  gradeDraft,
  gradeFromNet,
  gradeFromPickDelta,
  gradeManagerDraft,
  gradeManagerMoves,
  standoutMoves,
  standoutPicks,
} from "./review-grades";
import type {
  LeagueDraft,
  LeagueLineups,
  LeagueTransactions,
  PlayerSeasonStats,
} from "./season-review";

import realDraft from "../data/season-reviews/2026/draft.json";
import realStats from "../data/season-reviews/2026/player-season-stats.json";
import realLineups from "../data/season-reviews/2026/lineups.json";
import realTx from "../data/season-reviews/2026/transactions.json";

const committedDraft = realDraft as LeagueDraft;
const committedStats = realStats as PlayerSeasonStats;
const committedLineups = realLineups as LeagueLineups;
const committedTx = realTx as LeagueTransactions;

/** A week of lineups for one manager, starters only, everyone else on the bench. */
function week(
  w: number,
  manager: string,
  starters: [string, number | null][],
  bench: string[] = []
) {
  return {
    week: w,
    manager,
    starters: starters.map(([player, points]) => ({
      player,
      position: "RB",
      nflTeam: "LAR",
      points,
      slot: "RB",
    })),
    bench: bench.map((player) => ({
      player,
      position: "RB",
      nflTeam: "LAR",
      points: 0,
      slot: "BN",
    })),
  };
}

function lineups(weeks: ReturnType<typeof week>[]): LeagueLineups {
  return {
    season: 2026,
    regularSeasonWeeks: Math.max(...weeks.map((w) => w.week)),
    source: "test",
    lineups: weeks,
  } as unknown as LeagueLineups;
}

function log(rows: { date: string; manager: string; added: string | null; dropped: string | null }[]) {
  return {
    season: 2026,
    source: "test",
    transactions: rows.map((r) => ({ ...r, type: "FA" })),
  } as unknown as LeagueTransactions;
}

describe("grade boundaries", () => {
  it("places a move on the scale set from the season's distribution", () => {
    expect(gradeFromNet(93.1)).toBe("A");
    expect(gradeFromNet(50)).toBe("A");
    expect(gradeFromNet(49.9)).toBe("B");
    expect(gradeFromNet(15)).toBe("B");
    expect(gradeFromNet(0)).toBe("C");
    expect(gradeFromNet(-10)).toBe("D");
    expect(gradeFromNet(-35)).toBe("F");
    expect(gradeFromNet(-67.7)).toBe("F");
  });

  it("places a pick on the scale set from the board's distribution", () => {
    expect(gradeFromPickDelta(31)).toBe("A");
    expect(gradeFromPickDelta(8)).toBe("B");
    expect(gradeFromPickDelta(0)).toBe("C");
    expect(gradeFromPickDelta(-8)).toBe("D");
    expect(gradeFromPickDelta(-27)).toBe("F");
  });

  it("gives a move that changed nothing a C rather than no grade", () => {
    // A fifth of all moves net exactly zero — signed, never started, and the
    // man dropped never played for anyone else. That is an answer.
    expect(gradeFromNet(0)).toBe("C");
  });
});

describe("grading a manager's moves", () => {
  it("credits an add only for the weeks it actually had him", () => {
    const l = lineups([
      week(1, "rob", [["Keeper", 10]], []),
      week(2, "rob", [["Keeper", 10], ["Signing", 25]]),
      week(3, "rob", [["Keeper", 10], ["Signing", 25]]),
    ]);
    const moves = gradeManagerMoves(
      "rob",
      l,
      log([{ date: "2026-09-20", manager: "rob", added: "Signing", dropped: null }])
    );
    expect(moves).toHaveLength(1);
    expect(moves[0].gained).toBe(50);
    expect(moves[0].net).toBe(50);
    expect(moves[0].grade).toBe("A");
  });

  it("charges a drop only for what the player did elsewhere afterwards", () => {
    const l = lineups([
      week(1, "rob", [["Castoff", 5]]),
      week(2, "zach", [["Castoff", 30]]),
      week(3, "zach", [["Castoff", 30]]),
    ]);
    const moves = gradeManagerMoves(
      "rob",
      l,
      log([{ date: "2026-09-20", manager: "rob", added: null, dropped: "Castoff" }])
    );
    expect(moves[0].lost).toBe(60);
    expect(moves[0].net).toBe(-60);
    expect(moves[0].grade).toBe("F");
  });

  it("does not charge a drop for points scored after he was signed back", () => {
    // The trap: Rob dropped Hunter Henry, someone else started him, then Rob
    // signed him again. Counting the whole rest of the season against the first
    // drop charges him for points he went on to own, and charges him twice if
    // he drops the player again later.
    const l = lineups([
      week(1, "rob", [["Boomerang", 5]]),
      week(2, "trey", [["Boomerang", 12]]),
      week(3, "rob", [["Boomerang", 40]]),
      week(4, "rob", [["Boomerang", 40]]),
    ]);
    const moves = gradeManagerMoves(
      "rob",
      l,
      log([
        { date: "2026-09-20", manager: "rob", added: null, dropped: "Boomerang" },
        { date: "2026-09-27", manager: "rob", added: "Boomerang", dropped: null },
      ])
    );
    const drop = moves.find((m) => m.dropped === "Boomerang")!;
    const add = moves.find((m) => m.added === "Boomerang")!;
    expect(drop.lost, "only the single week away").toBe(12);
    expect(add.gained, "only the second spell, not the drafted week").toBe(80);
  });

  it("refuses to grade a move it cannot place against a roster", () => {
    // Signed and cut inside one week, so he never appears in a snapshot.
    const l = lineups([week(1, "rob", [["Someone", 10]])]);
    const moves = gradeManagerMoves(
      "rob",
      l,
      log([{ date: "2026-09-20", manager: "rob", added: "Ghost", dropped: null }])
    );
    expect(moves[0].grade).toBeNull();
    expect(moves[0].unresolved).toContain("Ghost");
    expect(moves[0].net).toBe(0);
  });

  it("counts a bye as no points rather than refusing the week", () => {
    const l = lineups([
      week(1, "rob", [["Anchor", 1]]),
      week(2, "rob", [["Anchor", 1], ["Signing", null]]),
      week(3, "rob", [["Anchor", 1], ["Signing", 20]]),
    ]);
    const moves = gradeManagerMoves(
      "rob",
      l,
      log([{ date: "2026-09-20", manager: "rob", added: "Signing", dropped: null }])
    );
    expect(moves[0].gained).toBe(20);
  });

  it("ignores other managers' rows in a league-wide log", () => {
    const l = lineups([
      week(1, "rob", [["A", 10]]),
      week(1, "zach", [["B", 10]]),
    ]);
    const moves = gradeManagerMoves(
      "rob",
      l,
      log([
        { date: "2026-09-20", manager: "zach", added: "B", dropped: null },
        { date: "2026-09-21", manager: "rob", added: "A", dropped: null },
      ])
    );
    expect(moves).toHaveLength(1);
    expect(moves[0].added).toBe("A");
  });

  it("returns nothing rather than guessing when there are no lineups", () => {
    expect(gradeManagerMoves("rob", null, log([]))).toEqual([]);
  });
});

describe("grading a draft", () => {
  const draft = {
    season: 2026,
    source: "test",
    rounds: 2,
    picks: [
      { manager: "a", round: 1, pick: 1, slot: 1, player: "Early Bust", position: "RB", keeper: false },
      { manager: "b", round: 1, pick: 2, slot: 2, player: "Solid", position: "RB", keeper: false },
      { manager: "c", round: 2, pick: 3, slot: 1, player: "Late Steal", position: "RB", keeper: false },
      { manager: "a", round: 2, pick: 4, slot: 2, player: "Unknown", position: "RB", keeper: false },
    ],
  } as unknown as LeagueDraft;

  const stats = {
    season: 2026,
    asOf: "2026-12-15",
    source: "test",
    players: [
      { player: "Early Bust", position: "RB", nflTeam: "LAR", posRank: 40, fantasyPoints: 10, rosteredBy: "a" },
      { player: "Solid", position: "RB", nflTeam: "LAR", posRank: 20, fantasyPoints: 100, rosteredBy: "b" },
      { player: "Late Steal", position: "RB", nflTeam: "LAR", posRank: 2, fantasyPoints: 300, rosteredBy: "c" },
    ],
  } as unknown as PlayerSeasonStats;

  it("ranks a pick against the players drafted, not the whole position", () => {
    // Late Steal is RB2 league-wide but only the 3rd running back taken and the
    // best of the three who were. Scoring him against RB2 would credit the pick
    // for undrafted players finishing below him.
    const graded = gradeDraft(draft, stats);
    const steal = graded.find((p) => p.player === "Late Steal")!;
    expect(steal.takenAtPosition).toBe(3);
    expect(steal.finishedAtPosition).toBe(1);
    expect(steal.delta).toBe(2);
  });

  it("marks the first pick down when he finishes last of those taken", () => {
    const bust = gradeDraft(draft, stats).find((p) => p.player === "Early Bust")!;
    expect(bust.takenAtPosition).toBe(1);
    expect(bust.finishedAtPosition).toBe(3);
    expect(bust.delta).toBe(-2);
  });

  it("refuses to grade a player with no captured finish", () => {
    const unknown = gradeDraft(draft, stats).find((p) => p.player === "Unknown")!;
    expect(unknown.grade).toBeNull();
    expect(unknown.unresolved).toContain("Unknown");
  });

  it("keeps the board in draft order and loses nobody", () => {
    const graded = gradeDraft(draft, stats);
    expect(graded.map((p) => p.pick)).toEqual([1, 2, 3, 4]);
  });

  it("returns nothing rather than guessing when there is no draft", () => {
    expect(gradeDraft(null, stats)).toEqual([]);
  });
});

describe("the realistic alternative to a weak pick", () => {
  /** p(n) builds one pick; everything is an RB unless told otherwise. */
  function p(
    pick: number,
    player: string,
    manager = "a",
    opts: { position?: string; keeper?: boolean } = {}
  ) {
    return {
      manager,
      round: Math.ceil(pick / 12),
      pick,
      slot: ((pick - 1) % 12) + 1,
      player,
      position: opts.position ?? "RB",
      keeper: opts.keeper ?? false,
    };
  }
  const mk = (picks: ReturnType<typeof p>[]) =>
    ({ season: 2026, source: "test", rounds: 16, picks }) as unknown as LeagueDraft;
  const stat = (player: string, fantasyPoints: number, position = "RB") => ({
    player,
    position,
    nflTeam: "LAR",
    posRank: 1,
    fantasyPoints,
    rosteredBy: "a",
  });
  const mkStats = (players: ReturnType<typeof stat>[]) =>
    ({ season: 2026, asOf: "2026-12-15", source: "test", players }) as unknown as PlayerSeasonStats;

  it("offers the best same-position player taken in the next twelve picks", () => {
    const graded = gradeDraft(
      mk([p(1, "Taken"), p(5, "Good"), p(9, "Best")]),
      mkStats([stat("Taken", 50), stat("Good", 100), stat("Best", 200)])
    );
    const alt = graded.find((x) => x.player === "Taken")!.alternative!;
    expect(alt.player).toBe("Best");
    expect(alt.picksLater).toBe(8);
    expect(alt.pointsGained).toBe(150);
  });

  it("will not reach past twelve picks for a better player", () => {
    // Thirteen picks later is the next manager's turn come round again; he was
    // not necessarily on the board.
    const graded = gradeDraft(
      mk([p(1, "Taken"), p(14, "TooLate")]),
      mkStats([stat("Taken", 50), stat("TooLate", 500)])
    );
    expect(graded.find((x) => x.player === "Taken")!.alternative).toBeUndefined();
  });

  it("takes the twelfth pick after, but not the thirteenth", () => {
    const inside = gradeDraft(
      mk([p(1, "Taken"), p(13, "Edge")]),
      mkStats([stat("Taken", 50), stat("Edge", 500)])
    );
    expect(inside.find((x) => x.player === "Taken")!.alternative?.player).toBe("Edge");
  });

  it("never crosses positions, because the ranks do not compare", () => {
    const graded = gradeDraft(
      mk([p(1, "Taken"), p(3, "BigQB", "b", { position: "QB" })]),
      mkStats([stat("Taken", 50), stat("BigQB", 600, "QB")])
    );
    expect(graded.find((x) => x.player === "Taken")!.alternative).toBeUndefined();
  });

  it("never offers another manager's keeper, who was never on the board", () => {
    // The bug this guards: Rob's pick 4 was being told it could have had
    // Jahmyr Gibbs, who was Tyler's keeper at pick 11 and unavailable to
    // everyone.
    const graded = gradeDraft(
      mk([p(1, "Taken"), p(6, "TheirKeeper", "b", { keeper: true })]),
      mkStats([stat("Taken", 50), stat("TheirKeeper", 600)])
    );
    expect(graded.find((x) => x.player === "Taken")!.alternative).toBeUndefined();
  });

  it("stays quiet when nobody in the window did better", () => {
    const graded = gradeDraft(
      mk([p(1, "Taken"), p(4, "Worse")]),
      mkStats([stat("Taken", 300), stat("Worse", 10)])
    );
    expect(graded.find((x) => x.player === "Taken")!.alternative).toBeUndefined();
  });

  it("offers nothing for a pick it could not grade", () => {
    const graded = gradeDraft(
      mk([p(1, "NoStats"), p(4, "Fine")]),
      mkStats([stat("Fine", 300)])
    );
    const miss = graded.find((x) => x.player === "NoStats")!;
    expect(miss.grade).toBeNull();
    expect(miss.alternative).toBeUndefined();
  });

  it("names a real alternative on the committed 2026 board", () => {
    const graded = gradeDraft(committedDraft, committedStats);
    // Courtland Sutton at 93 finished 70.5; Matthew Golden went one pick later
    // on 286.3, and was not a keeper.
    const sutton = graded.find((x) => x.player === "Courtland Sutton")!;
    expect(sutton.alternative?.player).toBe("Matthew Golden");
    expect(sutton.alternative?.picksLater).toBe(1);
  });

  it("offers no keeper anywhere on the committed 2026 board", () => {
    const graded = gradeDraft(committedDraft, committedStats);
    const keepers = new Set(
      committedDraft.picks.filter((x) => x.keeper).map((x) => x.player)
    );
    const offered = graded
      .map((x) => x.alternative?.player)
      .filter((name): name is string => Boolean(name));
    expect(offered.length).toBeGreaterThan(50);
    expect(offered.filter((name) => keepers.has(name))).toEqual([]);
  });

  it("leaves a defensible pick alone", () => {
    const graded = gradeDraft(committedDraft, committedStats);
    // Austin kept Bijan Robinson at 6 and no better back went in the next
    // twelve picks, so there is nothing to suggest.
    const bijan = graded.find((x) => x.player === "Bijan Robinson")!;
    expect(bijan.alternative).toBeUndefined();
  });
});

describe("the committed 2026 season", () => {
  it("grades every pick on the board or says why not", () => {
    const graded = gradeDraft(committedDraft, committedStats);
    expect(graded).toHaveLength(committedDraft.picks.length);
    for (const pick of graded) {
      if (pick.grade === null) expect(pick.unresolved, pick.player).toBeTruthy();
      else expect(pick.delta, pick.player).toBe(pick.takenAtPosition - pick.finishedAtPosition);
    }
  });

  it("spreads the grades rather than calling everything average", () => {
    // A scale that lands the whole league on C is not a scale. This is the
    // check that the thresholds still mean something if the data is re-cut.
    const grades = new Set(
      gradeDraft(committedDraft, committedStats)
        .map((p) => p.grade)
        .filter(Boolean)
    );
    expect(grades.size, "distinct draft grades awarded").toBeGreaterThanOrEqual(4);
  });

  it("balances a drop against the rival who picked the player up", () => {
    // Trey dropped Rashid Shaheed and Luke started him: whatever Trey is
    // charged, Luke must be credited, because it is the same weeks either way.
    const treyLoss = gradeManagerMoves("trey", committedLineups, committedTx)
      .filter((m) => m.dropped === "Rashid Shaheed")
      .reduce((s, m) => s + m.lost, 0);
    const lukeGain = gradeManagerMoves("luke", committedLineups, committedTx)
      .filter((m) => m.added === "Rashid Shaheed")
      .reduce((s, m) => s + m.gained, 0);
    expect(treyLoss).toBeGreaterThan(0);
    expect(lukeGain).toBeCloseTo(treyLoss, 2);
  });

  it("never charges a manager twice for dropping the same player", () => {
    // Rob dropped Hunter Henry, signed him back, and dropped him again. The
    // two drops must not both carry the weeks Henry spent away.
    const henry = gradeManagerMoves("rob", committedLineups, committedTx).filter(
      (m) => m.dropped === "Hunter Henry"
    );
    expect(henry.length, "two separate drops").toBe(2);
    const charged = henry.filter((m) => m.lost > 0);
    expect(charged.length, "only the drop he never undid").toBe(1);
  });

  it("agrees with the standouts the editorial leans on", () => {
    const moves = standoutMoves(gradeManagerMoves("rob", committedLineups, committedTx));
    expect(moves.best?.added).toBe("Tre Tucker");
    expect(moves.worst?.dropped).toBe("Caleb Douglas");

    const picks = standoutPicks(gradeManagerDraft("rob", committedDraft, committedStats));
    expect(picks.best?.player).toBe("Kyren Williams");
    expect(picks.worst?.player).toBe("Jaylen Waddle");
  });
});
