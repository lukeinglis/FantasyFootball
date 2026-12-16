/**
 * Reconcile a hand-entered season review dataset.
 *
 * Yahoo's Fantasy API is closed to this league, so season review data is typed
 * in from screenshots. This is the stand-in for an import step: it asserts that
 * the dataset agrees with itself before anybody commits it.
 *
 * Usage:
 *   npx tsx scripts/validate-season-review.ts            # every year on disk
 *   npx tsx scripts/validate-season-review.ts 2026       # one year
 *
 * Exits non-zero when anything fails, so it can gate a commit.
 */

import { readdirSync, readFileSync } from "fs";
import { resolve } from "path";
import { validateSeasonReview } from "../src/lib/season-review-validate";
import type {
  LeagueDraft,
  LeagueLineups,
  LeagueTransactions,
  ManagerSeason,
  PlayerSeasonStats,
  SeasonReview,
} from "../src/lib/season-review";

const DATA_DIR = resolve(
  import.meta.dirname || __dirname,
  "../src/data/season-reviews"
);

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf-8")) as T;
}

function yearsOnDisk(): number[] {
  return readdirSync(DATA_DIR)
    .filter((name) => /^\d{4}$/.test(name))
    .map(Number)
    .sort();
}

function checkYear(year: number): number {
  const dir = resolve(DATA_DIR, String(year));

  let review: SeasonReview;
  try {
    review = readJson<SeasonReview>(resolve(dir, "regular-season.json"));
  } catch {
    console.error(`${year}: no regular-season.json`);
    return 1;
  }

  let managerFiles: string[] = [];
  try {
    managerFiles = readdirSync(resolve(dir, "managers")).filter((f) =>
      f.endsWith(".json")
    );
  } catch {
    // A season with no manager detail yet is legitimate: the league-wide file
    // lands first and the per-manager transcriptions follow one at a time.
  }

  const managers = managerFiles.map((f) =>
    readJson<ManagerSeason>(resolve(dir, "managers", f))
  );

  let playerStats: PlayerSeasonStats | null = null;
  try {
    playerStats = readJson<PlayerSeasonStats>(
      resolve(dir, "player-season-stats.json")
    );
  } catch {
    // Optional: a season can be reviewed without league-wide player finishes.
  }

  let draft: LeagueDraft | null = null;
  let transactions: LeagueTransactions | null = null;
  let lineups: LeagueLineups | null = null;
  try {
    draft = readJson<LeagueDraft>(resolve(dir, "draft.json"));
  } catch {
    // Optional until the draft board has been captured.
  }
  try {
    transactions = readJson<LeagueTransactions>(resolve(dir, "transactions.json"));
  } catch {
    // Optional until the transaction log has been captured.
  }
  try {
    lineups = readJson<LeagueLineups>(resolve(dir, "lineups.json"));
  } catch {
    // Optional until the weekly matchup screens have been captured.
  }

  const issues = validateSeasonReview(
    review,
    managers,
    undefined,
    playerStats,
    draft,
    transactions,
    lineups
  );

  const label =
    `${year} (${review.standings.length} managers, ${review.matchups.length} matchups, ` +
    `${managers.length} transcribed, ${playerStats?.players.length ?? 0} player finishes, ` +
    `${draft?.picks.length ?? 0} picks, ${transactions?.transactions.length ?? 0} moves, ` +
    `${lineups?.lineups.length ?? 0} team-weeks)`;

  if (issues.length === 0) {
    console.log(`PASS  ${label}`);
    return 0;
  }

  console.error(`FAIL  ${label}`);
  for (const issue of issues) {
    console.error(`      ${issue.where}: ${issue.message}`);
  }
  return issues.length;
}

const requested = process.argv.slice(2).map(Number).filter(Number.isInteger);
const years = requested.length > 0 ? requested : yearsOnDisk();

if (years.length === 0) {
  console.error("No season review data found.");
  process.exit(1);
}

const failures = years.reduce((sum, year) => sum + checkYear(year), 0);

if (failures > 0) {
  console.error(`\n${failures} problem(s) found.`);
  process.exit(1);
}

console.log(`\nAll clear across ${years.length} season(s).`);
