/**
 * What is actually in the repo for a season review, and what is still missing.
 *
 * The season review is assembled from several independent captures, each of
 * which arrives at a different time and from a different Yahoo page. Without
 * a single place that says what has landed, "do we have everything?" is
 * answered by opening files one at a time and guessing.
 *
 *   npx tsx scripts/season-coverage.ts [year]
 *
 * Exits 0 always: an incomplete season is the normal state mid-collection,
 * not a failure. Use scripts/validate-season-review.ts for correctness.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import type {
  ManagerSeason,
  PlayerSeasonStats,
  SeasonReview,
} from "../src/lib/season-review";

const ROOT = resolve(import.meta.dirname, "..", "src", "data", "season-reviews");

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as T;
  } catch {
    return null;
  }
}

function bar(done: number, total: number, width = 24): string {
  if (total === 0) return "─".repeat(width);
  const filled = Math.round((done / total) * width);
  return "█".repeat(filled) + "░".repeat(width - filled);
}

function pct(done: number, total: number): string {
  if (total === 0) return "  n/a";
  return `${Math.round((done / total) * 100)}%`.padStart(5);
}

function report(year: number): void {
  const dir = join(ROOT, String(year));
  const review = readJson<SeasonReview>(join(dir, "regular-season.json"));

  if (!review) {
    console.log(`${year}: no regular-season.json — nothing to report`);
    return;
  }

  const slugs = review.standings.map((s) => s.slug);
  const weeks = review.regularSeasonWeeks;

  const managerDir = join(dir, "managers");
  const managers = new Map<string, ManagerSeason>();
  if (existsSync(managerDir)) {
    for (const file of readdirSync(managerDir)) {
      if (!file.endsWith(".json")) continue;
      const m = readJson<ManagerSeason>(join(managerDir, file));
      if (m) managers.set(file.replace(/\.json$/, ""), m);
    }
  }

  const stats = readJson<PlayerSeasonStats>(join(dir, "player-season-stats.json"));
  const owned = new Map<string, number>();
  for (const p of stats?.players ?? []) {
    if (p.rosteredBy) owned.set(p.rosteredBy, (owned.get(p.rosteredBy) ?? 0) + 1);
  }

  const leagueDraft = readJson<{ picks: { manager: string }[] }>(
    join(dir, "draft.json")
  );
  const picksByManager = new Map<string, number>();
  for (const pick of leagueDraft?.picks ?? []) {
    picksByManager.set(pick.manager, (picksByManager.get(pick.manager) ?? 0) + 1);
  }
  const leagueTx = readJson<{
    transactions: { manager: string }[];
    knownIncomplete?: { manager: string; reason: string }[];
  }>(join(dir, "transactions.json"));
  const txByManager = new Map<string, number>();
  for (const tx of leagueTx?.transactions ?? []) {
    txByManager.set(tx.manager, (txByManager.get(tx.manager) ?? 0) + 1);
  }
  const txPartial = new Set((leagueTx?.knownIncomplete ?? []).map((k) => k.manager));
  const leagueLineups = readJson<{ lineups: { week: number; manager: string }[] }>(
    join(dir, "lineups.json")
  );
  const weeksByManager = new Map<string, Set<number>>();
  for (const l of leagueLineups?.lineups ?? []) {
    const set = weeksByManager.get(l.manager) ?? new Set<number>();
    set.add(l.week);
    weeksByManager.set(l.manager, set);
  }
  const playoffs = readJson<unknown>(join(dir, "playoffs.json"));

  console.log(`\n═══ ${year} ═══\n`);

  // League-wide captures: each is one Yahoo page, present or absent.
  const leagueRows: [string, boolean, string][] = [
    ["Standings & matchups", true, `${review.matchups.length} matchups over ${weeks} weeks`],
    ["Player season finishes", !!stats, stats ? `${stats.players.length} players, ${owned.size}/${slugs.length} rosters` : "missing"],
    ["Draft board", !!leagueDraft, leagueDraft ? `${leagueDraft.picks.length} picks` : "missing — Yahoo draft results page"],
    ["Transaction log", !!leagueTx, leagueTx
      ? `${leagueTx.transactions.length} moves, ${txByManager.size}/${slugs.length} managers` +
        (txPartial.size ? `, ${txPartial.size} partial` : "")
      : "missing — Yahoo league transactions page"],
    ["Weekly lineups", !!leagueLineups, leagueLineups
      ? `${leagueLineups.lineups.length} team-weeks, ${weeksByManager.size}/${slugs.length} managers`
      : "missing — Yahoo weekly matchup screens"],
    ["Playoffs", !!playoffs, playoffs ? "present" : "missing — postseason not finished"],
  ];

  console.log("LEAGUE-WIDE");
  for (const [label, present, note] of leagueRows) {
    console.log(`  ${present ? "✓" : "·"} ${label.padEnd(24)} ${note}`);
  }

  // Per-manager: the expensive, inherently one-at-a-time capture.
  console.log("\nPER-MANAGER");
  console.log(
    `  ${"".padEnd(10)}${"roster".padEnd(8)}${"draft".padEnd(7)}` +
      `${"moves".padEnd(7)}lineups`
  );

  let weeksHave = 0;
  const weeksWant = slugs.length * weeks;

  for (const standing of [...review.standings].sort((a, b) => a.rank - b.rank)) {
    const slug = standing.slug;
    const m = managers.get(slug);
    const lineupWeeks =
      weeksByManager.get(slug) ?? new Set((m?.lineups ?? []).map((l) => l.week));
    weeksHave += lineupWeeks.size;

    const rosterFrom = m?.roster.length
      ? `${m.roster.length} file`
      : owned.has(slug)
        ? `${owned.get(slug)} stat`
        : "—";

    // A partial log is marked, never silently shown as a total.
    const txCount = txByManager.get(slug) ?? m?.transactions.length ?? 0;
    const moves = txCount
      ? `${txPartial.has(slug) ? "≥" : ""}${txCount}`
      : "—";

    const missing = [];
    for (let w = 1; w <= weeks; w += 1) if (!lineupWeeks.has(w)) missing.push(w);

    console.log(
      `  ${slug.padEnd(10)}${rosterFrom.padEnd(8)}` +
        `${String(picksByManager.get(slug) || m?.draft.length || "—").padEnd(7)}` +
        `${moves.padEnd(7)}` +
        `${bar(lineupWeeks.size, weeks)} ${pct(lineupWeeks.size, weeks)}` +
        (missing.length && missing.length < weeks
          ? `  missing wk ${missing.join(",")}`
          : "")
    );
  }

  console.log(
    `\n  lineup weeks: ${weeksHave}/${weeksWant} ` +
      `${bar(weeksHave, weeksWant)} ${pct(weeksHave, weeksWant)}`
  );

  // What to do next, in the order that costs least per unit of review unlocked.
  const next: string[] = [];
  if (!leagueDraft) next.push("Yahoo draft results page — one page, all picks");
  if (!leagueTx) next.push("Yahoo league transaction log — one page");
  if (weeksHave < weeksWant) {
    next.push(
      `${weeksWant - weeksHave} team-weeks of lineups — one page each, the long pole`
    );
  }
  if (!playoffs) next.push("playoff results — once the postseason ends");

  if (txPartial.size > 0) {
    console.log("\nPARTIAL TRANSACTION LOGS");
    for (const k of leagueTx?.knownIncomplete ?? []) {
      console.log(`  ${k.manager.padEnd(10)}${k.reason}`);
    }
  }

  if (next.length === 0) {
    console.log("\n  Nothing outstanding.\n");
  } else {
    console.log("\nSTILL NEEDED");
    next.forEach((n, i) => console.log(`  ${i + 1}. ${n}`));
    console.log();
  }
}

const arg = process.argv[2];
const years = arg
  ? [Number(arg)]
  : existsSync(ROOT)
    ? readdirSync(ROOT)
        .filter((d) => /^\d{4}$/.test(d))
        .map(Number)
        .sort((a, b) => b - a)
    : [];

if (years.length === 0) {
  console.log("No seasons found under src/data/season-reviews/");
} else {
  years.forEach(report);
}
