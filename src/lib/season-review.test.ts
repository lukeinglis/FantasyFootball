import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import {
  findReviewYearsForManager,
  getReviewRoster,
  hasReviewableSeason,
  reviewableManagerSlugs,
} from "./season-review";
import {
  getReviewEditorial,
  listEditorialSlugs,
} from "./season-review-editorial";
import type {
  LeagueDraft,
  LeagueLineups,
  LeagueTransactions,
  ManagerSeason,
  PlayerSeasonStats,
  SeasonReview,
} from "./season-review";
import { validateSeasonReview } from "./season-review-validate";

import realSeason from "../data/season-reviews/2026/regular-season.json";
import realRob from "../data/season-reviews/2026/managers/rob.json";
import realStats from "../data/season-reviews/2026/player-season-stats.json";
import realTx from "../data/season-reviews/2026/transactions.json";
import realLineups from "../data/season-reviews/2026/lineups.json";

/**
 * The committed datasets are typed in by hand, so they are checked here rather
 * than trusted. A transposed digit in a player total is invisible on the page
 * and permanent in the repository; this is the gate that catches it.
 */

const review = realSeason as SeasonReview;
const rob = realRob as ManagerSeason;
const stats = realStats as PlayerSeasonStats;
const committedTx = realTx as LeagueTransactions;
const committedLineups = realLineups as LeagueLineups;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe("the committed season review data", () => {
  it("reconciles with no issues", () => {
    const issues = validateSeasonReview(review, [rob], undefined, stats);
    expect(
      issues.map((i) => `${i.where}: ${i.message}`),
      "validation issues"
    ).toEqual([]);
  });

  it("derives a roster for all twelve managers from ownership", () => {
    // The ownership column is the only source for the eleven managers nobody
    // has transcribed. If it stops covering everyone, their review pages
    // quietly lose their one real section.
    const owned = new Map<string, number>();
    for (const p of stats.players) {
      if (p.rosteredBy) owned.set(p.rosteredBy, (owned.get(p.rosteredBy) ?? 0) + 1);
    }
    expect(owned.size).toBe(review.standings.length);
    for (const standing of review.standings) {
      expect(owned.get(standing.slug), standing.slug).toBeGreaterThanOrEqual(15);
      expect(owned.get(standing.slug), standing.slug).toBeLessThanOrEqual(18);
    }
  });

  it("agrees with the independently transcribed roster for Rob", () => {
    // Two sources, read by different parties: ChatGPT's manager file and the
    // commissioner's player-list screenshots. They must name the same players.
    const fromStats = stats.players
      .filter((p) => p.rosteredBy === "rob")
      .map((p) => p.player)
      .sort();
    const fromManager = rob.roster.map((r) => r.player).sort();
    expect(fromStats).toEqual(fromManager);
  });

  it("orders points by rank within every position", () => {
    const positions = [...new Set(stats.players.map((p) => p.position))];
    for (const position of positions) {
      const rows = stats.players
        .filter((p) => p.position === position)
        .sort((a, b) => a.posRank - b.posRank);
      for (let i = 1; i < rows.length; i += 1) {
        expect(
          rows[i].fantasyPoints,
          `${position}: ${rows[i].player} vs ${rows[i - 1].player}`
        ).toBeLessThanOrEqual(rows[i - 1].fantasyPoints);
      }
    }
  });

  it("prices every player on Rob's roster", () => {
    // Partial coverage is allowed in general, but Rob is the worked example:
    // if his roster stops being fully priced the review quietly loses a
    // section and nothing else would say so.
    const priced = new Set(stats.players.map((p) => p.player));
    const unpriced = rob.roster
      .map((r) => r.player)
      .filter((name) => !priced.has(name));
    expect(unpriced).toEqual([]);
  });

  it("covers every regular-season week for every manager", () => {
    expect(review.matchups).toHaveLength(
      (review.standings.length / 2) * review.regularSeasonWeeks
    );
  });

  it("keeps Rob's bye-week bench entries as null rather than zero", () => {
    // The distinction matters to the optimal-lineup maths, so it is asserted
    // rather than assumed: if a later edit normalises these to 0 the bench
    // suddenly looks full of startable players who scored nothing.
    const nulls = rob.lineups.flatMap((l) =>
      l.bench.filter((p) => p.points === null)
    );
    expect(nulls.length).toBeGreaterThan(0);
  });
});

describe("validateSeasonReview", () => {
  it("catches a standings row that does not match the matchups", () => {
    const broken = clone(review);
    broken.standings[0].wins += 1;

    const issues = validateSeasonReview(broken, []);
    expect(issues.some((i) => i.message.includes("standings say"))).toBe(true);
  });

  it("catches a mistyped points total", () => {
    const broken = clone(review);
    broken.standings[0].pointsFor += 10;

    const issues = validateSeasonReview(broken, []);
    expect(issues.some((i) => i.message.includes("for, standings say"))).toBe(true);
  });

  it("catches a weekly starter total that misses the official score", () => {
    const broken = clone(rob);
    broken.lineups[0].starters[0].points = 999;

    const issues = validateSeasonReview(review, [broken]);
    expect(
      issues.some((i) => i.message.includes("but the matchup says"))
    ).toBe(true);
  });

  it("catches an illegal starting slot", () => {
    const broken = clone(rob);
    broken.lineups[0].starters[0].slot = "TE";

    const issues = validateSeasonReview(review, [broken]);
    expect(issues.some((i) => i.message.includes("cannot start at TE"))).toBe(true);
  });

  it("catches a player listed twice in one week", () => {
    const broken = clone(rob);
    broken.lineups[0].bench.push({ ...broken.lineups[0].starters[0] });

    const issues = validateSeasonReview(review, [broken]);
    expect(issues.some((i) => i.message.includes("appears more than once"))).toBe(
      true
    );
  });

  it("catches a started player with no displayed score", () => {
    const broken = clone(rob);
    broken.lineups[0].starters[0].points = null;

    const issues = validateSeasonReview(review, [broken]);
    expect(
      issues.some((i) => i.message.includes("should have one, even zero"))
    ).toBe(true);
  });

  it("catches a transaction row that does nothing", () => {
    const broken = clone(rob);
    broken.transactions.push({ date: "2026-10-01", added: null, dropped: null, type: "FA" });

    const issues = validateSeasonReview(review, [broken]);
    expect(issues.some((i) => i.message.includes("adds and drops nobody"))).toBe(
      true
    );
  });

  it("catches a non-ISO transaction date", () => {
    const broken = clone(rob);
    broken.transactions[0].date = "12/09/2026";

    const issues = validateSeasonReview(review, [broken]);
    expect(issues.some((i) => i.message.includes("is not an ISO date"))).toBe(true);
  });

  it("catches a manager file for somebody not in the season", () => {
    const broken = clone(rob);
    broken.manager = "nobody";

    const issues = validateSeasonReview(review, [broken]);
    expect(
      issues.some((i) => i.message.includes("not in the standings"))
    ).toBe(true);
  });

  it("catches a player finish attributed to the wrong manager", () => {
    const broken = clone(stats);
    const dak = broken.players.find((p) => p.player === "Dak Prescott");
    if (dak) dak.rosteredBy = "luke";

    const issues = validateSeasonReview(review, [rob], undefined, broken);
    expect(
      issues.some((i) => i.message.includes('attributed to "luke"'))
    ).toBe(true);
  });

  it("catches points that beat a better rank", () => {
    const broken = clone(stats);
    const qb2 = broken.players.find((p) => p.player === "Dak Prescott");
    if (qb2) qb2.fantasyPoints = 9999;

    const issues = validateSeasonReview(review, [], undefined, broken);
    expect(issues.some((i) => i.message.includes("but scored more"))).toBe(true);
  });

  it("catches a roster the ownership column left short", () => {
    const broken = clone(stats);
    broken.players = broken.players.filter((p) => p.rosteredBy !== "greg");

    const issues = validateSeasonReview(review, [], undefined, broken);
    expect(issues.some((i) => i.message.includes("holds no players"))).toBe(true);
  });

  it("catches a player finish with a nonsense rank", () => {
    const broken = clone(stats);
    broken.players[0].posRank = 0;

    const issues = validateSeasonReview(review, [], undefined, broken);
    expect(issues.some((i) => i.message.includes("is not a rank"))).toBe(true);
  });

  it("catches a finish rostered by somebody not in the league", () => {
    const broken = clone(stats);
    broken.players[0].rosteredBy = "nobody";

    const issues = validateSeasonReview(review, [], undefined, broken);
    expect(
      issues.some((i) => i.message.includes("unknown manager"))
    ).toBe(true);
  });
});

// ── League-wide draft and transaction captures ────────────────────

/** A clean 2-round board for every manager in the committed season. */
function leagueDraft(): LeagueDraft {
  const slugs = review.standings.map((s) => s.slug);
  const picks = [];
  let overall = 1;
  for (let round = 1; round <= 2; round += 1) {
    // Snake, so the order reverses each round — the validator only cares
    // that counts match and pick numbers are unique.
    const order = round % 2 === 1 ? slugs : [...slugs].reverse();
    for (const manager of order) {
      picks.push({
        manager,
        round,
        pick: overall,
        overall,
        player: `Player ${overall}`,
        position: "RB",
        keeper: false,
      });
      overall += 1;
    }
  }
  return { season: review.season, source: "test", rounds: 2, picks };
}

function leagueTransactions(): LeagueTransactions {
  return {
    season: review.season,
    source: "test",
    transactions: [
      {
        manager: "rob",
        date: "2026-12-09",
        type: "FA",
        added: "Jaylen Wright",
        dropped: "Tank Bigsby",
      },
    ],
  };
}

describe("league draft validation", () => {
  it("accepts a complete, even board", () => {
    const issues = validateSeasonReview(
      review, [], undefined, null, leagueDraft(), null
    );
    expect(issues.map((i) => `${i.where}: ${i.message}`)).toEqual([]);
  });

  it("catches a repeated pick number", () => {
    const draft = leagueDraft();
    draft.picks[1].pick = draft.picks[0].pick;

    const issues = validateSeasonReview(review, [], undefined, null, draft, null);
    expect(issues.some((i) => i.message.includes("already used by"))).toBe(true);
  });

  it("catches the same player drafted twice", () => {
    const draft = leagueDraft();
    draft.picks[1].player = draft.picks[0].player;

    const issues = validateSeasonReview(review, [], undefined, null, draft, null);
    expect(issues.some((i) => i.message.includes("already drafted"))).toBe(true);
  });

  it("catches a manager holding the wrong number of picks", () => {
    const draft = leagueDraft();
    draft.picks.pop();

    const issues = validateSeasonReview(review, [], undefined, null, draft, null);
    expect(
      issues.some((i) => i.message.includes("different pick counts"))
    ).toBe(true);
  });

  it("catches a manager with no picks at all", () => {
    const draft = leagueDraft();
    draft.picks = draft.picks.filter((p) => p.manager !== "greg");

    const issues = validateSeasonReview(review, [], undefined, null, draft, null);
    expect(issues.some((i) => i.message.includes("greg has no picks"))).toBe(true);
  });
});

describe("league transaction validation", () => {
  it("accepts a clean log", () => {
    const issues = validateSeasonReview(
      review, [], undefined, null, null, leagueTransactions()
    );
    expect(issues.map((i) => `${i.where}: ${i.message}`)).toEqual([]);
  });

  it("catches a non-ISO date", () => {
    const tx = leagueTransactions();
    tx.transactions[0].date = "09/12/2026";

    const issues = validateSeasonReview(review, [], undefined, null, null, tx);
    expect(issues.some((i) => i.message.includes("not ISO"))).toBe(true);
  });

  it("catches a move that does nothing", () => {
    const tx = leagueTransactions();
    tx.transactions[0].added = null;
    tx.transactions[0].dropped = null;

    const issues = validateSeasonReview(review, [], undefined, null, null, tx);
    expect(
      issues.some((i) => i.message.includes("adds nobody and drops nobody"))
    ).toBe(true);
  });

  it("catches a move by somebody not in the league", () => {
    const tx = leagueTransactions();
    tx.transactions[0].manager = "nobody";

    const issues = validateSeasonReview(review, [], undefined, null, null, tx);
    expect(issues.some((i) => i.message.includes("unknown manager"))).toBe(true);
  });
});

describe("the committed transaction log", () => {
  it("validates against the committed rosters", () => {
    const issues = validateSeasonReview(
      review, [rob], undefined, stats, null, committedTx
    );
    expect(issues.map((i) => `${i.where}: ${i.message}`)).toEqual([]);
  });

  it("matches Rob's independently transcribed log exactly", () => {
    const mine = committedTx.transactions
      .filter((t) => t.manager === "rob")
      .map((t) => `${t.date}|${t.type}|${t.added ?? ""}|${t.dropped ?? ""}`)
      .sort();
    const his = rob.transactions
      .map((t) => `${t.date}|${t.type}|${t.added ?? ""}|${t.dropped ?? ""}`)
      .sort();
    expect(mine).toEqual(his);
  });

  it("covers every manager in the league", () => {
    const seen = new Set(committedTx.transactions.map((t) => t.manager));
    for (const s of review.standings) {
      expect(seen.has(s.slug), s.slug).toBe(true);
    }
  });

  it("flags a partial log rather than presenting it as complete", () => {
    // Zach's capture stops mid-season. That must stay declared: an undeclared
    // partial log reads as a real move count and quietly understates him.
    const flagged = new Set(
      (committedTx.knownIncomplete ?? []).map((k) => k.manager)
    );
    expect(flagged.has("zach")).toBe(true);
    for (const k of committedTx.knownIncomplete ?? []) {
      expect(k.reason.length, k.manager).toBeGreaterThan(20);
    }
  });

  it("catches a missing move once the partial flag is removed", () => {
    // Proves the reconciliation actually fires: unflag Zach and his
    // uncaptured page should surface as an unexplained acquisition.
    const broken = clone(committedTx);
    broken.knownIncomplete = [];

    const issues = validateSeasonReview(
      review, [], undefined, stats, null, broken
    );
    expect(
      issues.some((i) => i.message.includes("a move is missing from the log"))
    ).toBe(true);
  });
});

describe("the committed weekly lineups", () => {
  it("validates against the standings, matchups and Rob's own file", () => {
    const issues = validateSeasonReview(
      review, [rob], undefined, stats, null, null, committedLineups
    );
    expect(issues.map((i) => `${i.where}: ${i.message}`)).toEqual([]);
  });

  it("covers every manager in every regular-season week", () => {
    // 12 x 14. Anything short is a matchup screen nobody captured, and the
    // metrics that average over a season would silently average over fewer.
    const seen = new Set(
      committedLineups.lineups.map((l) => `${l.week}|${l.manager}`)
    );
    expect(seen.size).toBe(
      review.standings.length * review.regularSeasonWeeks
    );
    for (const s of review.standings) {
      for (let w = 1; w <= review.regularSeasonWeeks; w += 1) {
        expect(seen.has(`${w}|${s.slug}`), `${s.slug} week ${w}`).toBe(true);
      }
    }
  });

  it("has every team-week's starters summing to its matchup score", () => {
    // The checksum the whole capture rests on, asserted directly rather than
    // only through the validator, so a failure says which week broke.
    for (const entry of committedLineups.lineups) {
      const m = review.matchups.find(
        (x) =>
          x.week === entry.week &&
          (x.manager1 === entry.manager || x.manager2 === entry.manager)
      );
      expect(m, `${entry.manager} week ${entry.week}`).toBeDefined();
      const official =
        m!.manager1 === entry.manager ? m!.points1 : m!.points2;
      const total = entry.starters.reduce((sum, p) => sum + (p.points ?? 0), 0);
      expect(
        Math.abs(total - official),
        `${entry.manager} week ${entry.week}: ${total} vs ${official}`
      ).toBeLessThan(0.011);
    }
  });

  it("agrees with Rob's independently transcribed weeks, row for row", () => {
    // Rob's 14 weeks were read off his own team page months before the
    // matchup screens were read. Two transcriptions, one dataset: if they
    // ever diverge, one of them is wrong and neither should be trusted.
    const render = (p: { player: string; points: number | null; slot?: string }) =>
      `${p.slot ?? "-"}|${p.player}|${p.points ?? "null"}`;
    for (const week of rob.lineups) {
      const mine = committedLineups.lineups.find(
        (l) => l.manager === "rob" && l.week === week.week
      );
      expect(mine, `week ${week.week}`).toBeDefined();
      expect(mine!.starters.map(render), `week ${week.week} starters`).toEqual(
        week.starters.map(render)
      );
      expect(mine!.bench.map(render), `week ${week.week} bench`).toEqual(
        week.bench.map(render)
      );
    }
  });

  it("never records a bye as a zero for a started player", () => {
    // null and 0 mean different things and the distinction drives the
    // optimal-lineup pool. A starter is on the field, so it is always a
    // number; a bench player on a bye is always null.
    for (const entry of committedLineups.lineups) {
      for (const p of entry.starters) {
        expect(p.points, `${entry.manager} w${entry.week} ${p.player}`)
          .not.toBeNull();
      }
    }
    const benchNulls = committedLineups.lineups.flatMap((l) =>
      l.bench.filter((p) => p.points === null)
    );
    expect(benchNulls.length).toBeGreaterThan(0);
  });

  it("catches a mistyped player total", () => {
    // Proves the checksum fires rather than merely existing.
    const broken = clone(committedLineups);
    broken.lineups[0].starters[0].points =
      (broken.lineups[0].starters[0].points ?? 0) + 1;

    const issues = validateSeasonReview(
      review, [], undefined, null, null, null, broken
    );
    expect(
      issues.some((i) => i.message.includes("but the matchup says"))
    ).toBe(true);
  });

  it("catches a dropped team-week", () => {
    const broken = clone(committedLineups);
    broken.lineups = broken.lineups.filter(
      (l) => !(l.manager === "greg" && l.week === 7)
    );

    const issues = validateSeasonReview(
      review, [], undefined, null, null, null, broken
    );
    expect(
      issues.some((i) => i.message === "no lineup for this team-week")
    ).toBe(true);
  });

  it("catches a disagreement with a manager's own file", () => {
    const broken = clone(committedLineups);
    const week1 = broken.lineups.find(
      (l) => l.manager === "rob" && l.week === 1
    )!;
    week1.starters[0].player = "Somebody Else";
    week1.starters[0].points = 34.07;

    const issues = validateSeasonReview(
      review, [rob], undefined, null, null, null, broken
    );
    expect(
      issues.some((i) => i.message.includes("disagree with rob.json"))
    ).toBe(true);
  });
});


/**
 * Reviews are released one at a time, by hand, over several days. These tests
 * are about the gate itself rather than about who happens to be published
 * today: an assertion naming this afternoon's running order would fail on every
 * release, which is the one time nobody wants a red suite.
 */
describe("the release gate", () => {
  const year = 2026;
  const finished = review.standings
    .filter((s) => !s.qualified)
    .map((s) => s.slug)
    .sort();

  it("has copy written for every manager whose season is over", () => {
    const written = listEditorialSlugs(year);
    expect(finished.filter((slug) => !written.includes(slug))).toEqual([]);
  });

  it("holds back a review whose copy is marked unpublished", () => {
    const held = listEditorialSlugs(year).filter(
      (slug) => getReviewEditorial(year, slug)?.published === false
    );
    for (const slug of held) {
      expect(hasReviewableSeason(year, slug), `${slug} is held back`).toBe(
        false
      );
      expect(reviewableManagerSlugs(year), `${slug} is not a built page`).not.toContain(slug);
      expect(findReviewYearsForManager(slug), `${slug} has no profile link`).not.toContain(year);
    }
  });

  it("releases a review whose copy does not hold it back", () => {
    const out = listEditorialSlugs(year).filter(
      (slug) =>
        getReviewEditorial(year, slug)?.published === true &&
        finished.includes(slug)
    );
    for (const slug of out) {
      expect(hasReviewableSeason(year, slug), `${slug} is released`).toBe(true);
      expect(findReviewYearsForManager(slug), `${slug} links from his profile`).toContain(year);
    }
  });

  it("keeps a held-back review in the repository, written and unreadable", () => {
    // The copy is finished and committed; only the flag is withholding it. If
    // this ever failed the other way, a release would mean writing the review
    // rather than flipping a line, which is not the workflow.
    for (const slug of listEditorialSlugs(year)) {
      const editorial = getReviewEditorial(year, slug);
      expect(editorial, slug).not.toBeNull();
      expect(editorial!.headline, `${slug} headline`).toBeTruthy();
      expect(editorial!.verdict, `${slug} verdict`).toBeTruthy();
      expect(editorial!.content.trim().length, `${slug} body`).toBeGreaterThan(400);
    }
  });

  it("spells the flag as a real boolean, so a typo cannot release early", () => {
    // `published: no` is the trap. js-yaml reads YAML 1.2, where `no` is the
    // string "no" rather than false — and any non-false value publishes. A
    // review would go live days early and look entirely intentional.
    for (const slug of listEditorialSlugs(year)) {
      const raw = readFileSync(
        join(process.cwd(), "src", "content", "reviews", String(year), `${slug}.mdx`),
        "utf-8"
      );
      const line = raw.split(/\r?\n/).find((l) => l.startsWith("published:"));
      if (line !== undefined) {
        expect(line, `${slug} flag`).toMatch(/^published: (true|false)$/);
      }
    }
  });

  it("tells the hub exactly what it tells the review page", () => {
    const roster = getReviewRoster(year);
    for (const entry of roster) {
      expect(entry.hasReview, `${entry.slug} on the hub`).toBe(
        hasReviewableSeason(year, entry.slug)
      );
    }
    // Anyone still alive in the playoffs is pending whatever his copy says.
    for (const entry of roster.filter((r) => r.qualified)) {
      expect(entry.hasReview, `${entry.slug} is still playing`).toBe(false);
    }
  });
});
