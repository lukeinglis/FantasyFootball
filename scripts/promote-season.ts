/**
 * Fold a finished season into the site's canonical history.
 *
 * Season reviews live in their own namespace while a season is in progress,
 * because `src/data/seasons/` is read wholesale by manager-stats: a file
 * dropped there mid-postseason silently changes every manager's personal
 * records and streaks while their season-by-season table, which is fed by
 * all-time-records.json, still stops a year earlier. This script is the one
 * deliberate step that joins the two, and it runs once the playoffs are done.
 *
 * It refuses to run without playoff results, so a season cannot be half-counted.
 *
 * Usage:
 *   npx tsx scripts/promote-season.ts 2026
 *   npx tsx scripts/promote-season.ts 2026 --league-key=470.l.655705 --force
 *
 * Afterwards, to refresh the derived records:
 *   npx tsx scripts/compute-records.ts
 *
 * `src/data/history.json` stays a manual edit. It is the list of completed
 * seasons and `src/lib/season.ts` derives the current season from its first
 * entry, so adding a year there moves the whole site forward by one and should
 * be a decision, not a side effect.
 */

import { existsSync, readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import { validateSeasonReview } from "../src/lib/season-review-validate";
import type { ManagerSeason, SeasonReview } from "../src/lib/season-review";
import { readdirSync } from "fs";

const ROOT = resolve(import.meta.dirname || __dirname, "..");
const REVIEWS_DIR = resolve(ROOT, "src/data/season-reviews");

interface PlayoffMatchup {
  week: number;
  manager1: string;
  manager2: string;
  points1: number;
  points2: number;
  /** A consolation bracket game, which does not count toward a title. */
  isConsolation?: boolean;
}

interface PlayoffFile {
  season: number;
  endWeek: number;
  source: string;
  matchups: PlayoffMatchup[];
}

interface CanonicalMatchup {
  week: number;
  isPlayoffs: boolean;
  isConsolation: boolean;
  team1: string;
  manager1: string;
  points1: number;
  team2: string;
  manager2: string;
  points2: number;
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf-8")) as T;
}

function fail(message: string): never {
  console.error(`\n  ${message}\n`);
  process.exit(1);
}

const args = process.argv.slice(2);
const year = Number(args.find((a) => /^\d{4}$/.test(a)));
const force = args.includes("--force");
const leagueKeyArg = args
  .find((a) => a.startsWith("--league-key="))
  ?.split("=")[1];

if (!Number.isInteger(year)) {
  fail("Give a four-digit year: npx tsx scripts/promote-season.ts 2026");
}

const yearDir = resolve(REVIEWS_DIR, String(year));
const reviewPath = resolve(yearDir, "regular-season.json");
const playoffPath = resolve(yearDir, "playoffs.json");

if (!existsSync(reviewPath)) {
  fail(`No review data for ${year}: ${reviewPath} does not exist.`);
}

const review = readJson<SeasonReview>(reviewPath);

// ── Refuse to promote an unfinished season ────────────────────────

if (!existsSync(playoffPath)) {
  fail(
    `${year} has no playoff results yet (${playoffPath} is missing), so it ` +
      `cannot join the canonical history.\n` +
      `  Promoting a regular season on its own would leave the all-time ` +
      `records counting a partial year.\n` +
      `  Transcribe the postseason into playoffs.json first.`
  );
}

const playoffs = readJson<PlayoffFile>(playoffPath);

// ── Reconcile before writing anything ─────────────────────────────

const managerFiles = existsSync(resolve(yearDir, "managers"))
  ? readdirSync(resolve(yearDir, "managers")).filter((f) => f.endsWith(".json"))
  : [];
const managers = managerFiles.map((f) =>
  readJson<ManagerSeason>(resolve(yearDir, "managers", f))
);

const issues = validateSeasonReview(review, managers);
if (issues.length > 0) {
  for (const issue of issues) console.error(`  ${issue.where}: ${issue.message}`);
  fail(`${issues.length} validation problem(s). Fix the data before promoting.`);
}

// ── Build the canonical shape ─────────────────────────────────────

const bySlug = new Map(review.standings.map((s) => [s.slug, s]));

function side(slug: string): { team: string; manager: string } {
  const standing = bySlug.get(slug);
  if (!standing) fail(`Unknown manager "${slug}" in ${year} matchups.`);
  return { team: standing.team, manager: standing.manager };
}

const regularMatchups: CanonicalMatchup[] = review.matchups.map((m) => {
  const a = side(m.manager1);
  const b = side(m.manager2);
  return {
    week: m.week,
    isPlayoffs: false,
    isConsolation: false,
    team1: a.team,
    manager1: a.manager,
    points1: m.points1,
    team2: b.team,
    manager2: b.manager,
    points2: m.points2,
  };
});

const playoffMatchups: CanonicalMatchup[] = playoffs.matchups.map((m) => {
  const a = side(m.manager1);
  const b = side(m.manager2);
  return {
    week: m.week,
    isPlayoffs: true,
    isConsolation: m.isConsolation ?? false,
    team1: a.team,
    manager1: a.manager,
    points1: m.points1,
    team2: b.team,
    manager2: b.manager,
    points2: m.points2,
  };
});

const matchups = [...regularMatchups, ...playoffMatchups].sort(
  (a, b) => a.week - b.week
);

// Reuse a league key already on disk when one is not supplied: the Yahoo API is
// closed to this league, so a key cannot be looked up.
const existingSeasonPath = resolve(ROOT, "src/data/seasons", `${year}.json`);
const existingLeagueKey = existsSync(existingSeasonPath)
  ? readJson<{ leagueKey?: string }>(existingSeasonPath).leagueKey
  : undefined;
const leagueKey = leagueKeyArg ?? existingLeagueKey ?? null;

if (!leagueKey) {
  console.warn(
    `  Note: no league key for ${year}. Pass --league-key=<key> if you have it; ` +
      `nothing on the site needs it, but the other season files carry one.`
  );
}

const canonical = {
  season: review.season,
  leagueKey,
  endWeek: String(playoffs.endWeek),
  playoffStart: String(review.regularSeasonWeeks + 1),
  standings: review.standings
    .slice()
    .sort((a, b) => a.rank - b.rank)
    .map((s) => ({
      teamName: s.team,
      managerName: s.manager,
      rank: s.rank,
      wins: s.wins,
      losses: s.losses,
      ties: s.ties,
      pointsFor: s.pointsFor,
      pointsAgainst: s.pointsAgainst,
    })),
  totalMatchups: matchups.length,
  matchups,
};

// ── Write ─────────────────────────────────────────────────────────

const targets = [
  existingSeasonPath,
  resolve(ROOT, "scripts/history-data", `${year}.json`),
];

for (const target of targets) {
  if (existsSync(target) && !force) {
    fail(`${target} already exists. Pass --force to overwrite it.`);
  }
}

for (const target of targets) {
  writeFileSync(target, `${JSON.stringify(canonical, null, 2)}\n`, "utf-8");
  console.log(`  wrote ${target}`);
}

console.log(
  [
    "",
    `  ${year} promoted: ${regularMatchups.length} regular-season and ` +
      `${playoffMatchups.length} playoff matchups.`,
    "",
    "  Next:",
    "    npx tsx scripts/compute-records.ts     # regenerate all-time records",
    "    npm test                               # confirm nothing shifted unexpectedly",
    "",
    "  Then add the champion to src/data/history.json by hand, which is what",
    "  moves the site's notion of the current season forward.",
    "",
  ].join("\n")
);
