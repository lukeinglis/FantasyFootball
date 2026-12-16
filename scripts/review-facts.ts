/**
 * Print everything a season review could truthfully say about a manager.
 *
 * The editorial copy in `src/content/reviews/` is opinion, but every number in
 * it has to be a fact. This script is where those facts come from: it calls
 * the same library the page calls, so a figure quoted in a review and the
 * figure rendered beside it cannot drift. Writing a review means running this
 * first and quoting only what it prints.
 *
 *   npx tsx scripts/review-facts.ts 2026 rob greg
 *   npx tsx scripts/review-facts.ts 2026          # every reviewable manager
 */
import {
  loadSeasonReview,
  buildManagerSeason,
  loadPlayerSeasonStats,
  indexPlayerStats,
  loadLeagueDraft,
  loadLeagueLineups,
  loadLeagueTransactions,
  reviewableManagerSlugs,
  getStanding,
} from "@/lib/season-review";
import {
  computeSeasonMetrics,
  computeAllSeasonMetrics,
  analyzeLineups,
  computeDraftRetention,
  computeRosterValue,
  computeTurnover,
} from "@/lib/season-metrics";
import { getManagerSeasonBreakdowns } from "@/lib/manager-stats";
import {
  gradeManagerDraft,
  gradeManagerMoves,
  standoutMoves,
  standoutPicks,
} from "@/lib/review-grades";

const year = Number(process.argv[2] ?? 2026);
const review = loadSeasonReview(year);
if (!review) {
  console.error(`no season review data for ${year}`);
  process.exit(1);
}

const asked = process.argv.slice(3);
const slugs = asked.length > 0 ? asked : reviewableManagerSlugs(year);

const byPlayer = indexPlayerStats(loadPlayerSeasonStats(year));
const playerStats = loadPlayerSeasonStats(year);
const draft = loadLeagueDraft(year);
const tx = loadLeagueTransactions(year);
const leagueLineups = loadLeagueLineups(year);
const names = Object.fromEntries(review.standings.map((s) => [s.slug, s.manager]));
const n = (v: number | null | undefined, d = 2) =>
  v === null || v === undefined ? "—" : v.toFixed(d);
const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `${(v * 100).toFixed(0)}%`;

// ── League context, so a manager can be placed against the other eleven ──
console.log(`### ${year} LEAGUE — every manager, most unlucky first`);
const all = computeAllSeasonMetrics(review);
for (const m of [...all].sort((a, b) => a.luck - b.luck)) {
  console.log(
    `  ${names[m.slug].padEnd(8)} #${String(m.rank).padStart(2)} ${m.wins}-${m.losses}` +
      `  PF ${n(m.pointsFor)} (#${m.pointsForRank})  PA ${n(m.pointsAgainst)} (#${m.pointsAgainstRank} most)` +
      `  all-play ${m.allPlay.wins}-${m.allPlay.losses}  xW ${n(m.expectedWins)}  luck ${n(m.luck)}` +
      `  avgRank ${n(m.averageWeeklyRank)}  sd ${n(m.consistency)}`
  );
}

// Weekly league highs and lows, for "biggest score of the season" claims.
const everyScore = all.flatMap((m) =>
  m.weeks.map((w) => ({ slug: m.slug, week: w.week, points: w.points }))
);
const ranked = [...everyScore].sort((a, b) => b.points - a.points);
console.log("\n  highest single weeks:");
for (const s of ranked.slice(0, 5))
  console.log(`    ${n(s.points)}  ${names[s.slug]} wk${s.week}`);
console.log("  lowest single weeks:");
for (const s of ranked.slice(-5).reverse())
  console.log(`    ${n(s.points)}  ${names[s.slug]} wk${s.week}`);

const margins = all.flatMap((m) =>
  m.weeks.map((w) => ({ slug: m.slug, week: w.week, margin: w.margin, opp: w.opponentSlug }))
);
console.log("\n  narrowest results:");
for (const g of [...margins].sort((a, b) => Math.abs(a.margin) - Math.abs(b.margin)).slice(0, 6))
  console.log(`    ${n(g.margin).padStart(7)}  ${names[g.slug]} v ${names[g.opp]} wk${g.week}`);
console.log("  widest results:");
for (const g of [...margins].sort((a, b) => Math.abs(b.margin) - Math.abs(a.margin)).slice(0, 6))
  console.log(`    ${n(g.margin).padStart(7)}  ${names[g.slug]} v ${names[g.opp]} wk${g.week}`);

// Draft board, so "he passed on X" can be checked rather than assumed.
if (draft) {
  const withFinish = draft.picks.map((p) => ({ ...p, fin: byPlayer.get(p.player) ?? null }));
  console.log("\n  best picks in the draft, by position finish:");
  for (const p of withFinish
    .filter((p) => p.fin && p.fin.posRank <= 6)
    .sort((a, b) => (b.fin!.fantasyPoints ?? 0) - (a.fin!.fantasyPoints ?? 0))
    .slice(0, 14))
    console.log(
      `    rd${String(p.round).padStart(2)} pk${String(p.pick).padStart(3)} ${names[p.manager].padEnd(8)} ${p.player.padEnd(22)} ${p.fin!.position}${p.fin!.posRank} ${n(p.fin!.fantasyPoints, 1)}${p.keeper ? " KEEPER" : ""}`
    );
  console.log("\n  undrafted players who finished top-12 at their position:");
  for (const s of [...byPlayer.values()]
    .filter((s) => s.posRank <= 12 && !draft.picks.some((p) => p.player === s.player))
    .sort((a, b) => b.fantasyPoints - a.fantasyPoints))
    console.log(
      `    ${s.player.padEnd(22)} ${s.position}${s.posRank} ${n(s.fantasyPoints, 1)}  held by ${s.rosteredBy ?? "nobody"}`
    );
}

// ── Per manager ──────────────────────────────────────────────────────
for (const slug of slugs) {
  const st = getStanding(review, slug);
  const m = computeSeasonMetrics(review, slug);
  const ms = buildManagerSeason(year, slug);
  if (!st || !m || !ms) {
    console.log(`\n### ${slug}: no data`);
    continue;
  }

  const lm = analyzeLineups(
    ms,
    m.weeks.map((w) => ({ week: w.week, opponentPoints: w.opponentPoints, result: w.result }))
  );
  const ret = computeDraftRetention(ms, byPlayer);
  const rv = computeRosterValue(ms, byPlayer, review.standings.length);
  const to = computeTurnover(ms);
  if (!ret || !rv) {
    console.log(`\n### ${slug}: no draft or roster data`);
    continue;
  }
  const partial = (tx?.knownIncomplete ?? []).find((k) => k.manager === slug);
  const pickGrades = gradeManagerDraft(slug, draft, playerStats);
  const moveGrades = gradeManagerMoves(slug, leagueLineups, tx);

  console.log(`\n\n${"=".repeat(76)}`);
  console.log(`### ${m.manager.toUpperCase()} (${slug}) — ${st.team}`);
  console.log("=".repeat(76));
  console.log(
    `${m.wins}-${m.losses} rank ${m.rank}/${review.standings.length} | PF ${n(m.pointsFor)} (#${m.pointsForRank}) | PA ${n(m.pointsAgainst)} (#${m.pointsAgainstRank} most)`
  );
  console.log(
    `all-play ${m.allPlay.wins}-${m.allPlay.losses} | xW ${n(m.expectedWins)} | luck ${n(m.luck)} | avg weekly rank ${n(m.averageWeeklyRank)} | std dev ${n(m.consistency)}`
  );
  console.log(
    `high wk${m.highWeek?.week} ${n(m.highWeek?.points)} | low wk${m.lowWeek?.week} ${n(m.lowWeek?.points)}`
  );
  console.log(
    `lineup eff ${pct(lm.efficiency)} | left on bench ${n(lm.totalPointsLeftOnBench)} | flippable losses [${lm.flippableLosses.join(", ")}] | QB cost ${n(lm.qbDeltaTotal)} | worst card ${lm.worstWeek ? `wk${lm.worstWeek.week} (-${n(lm.worstWeek.pointsLeftOnBench)})` : "—"}`
  );

  console.log("\nWEEKS");
  for (const w of m.weeks) {
    const l = lm.weeks.find((x) => x.week === w.week);
    console.log(
      `  wk${String(w.week).padStart(2)} ${w.result} ${n(w.points).padStart(7)}-${n(w.opponentPoints).padEnd(7)} v ${names[w.opponentSlug].padEnd(8)}` +
        ` margin ${n(w.margin).padStart(7)}  rank ${w.leagueRank}/12  all-play ${w.allPlay.wins}-${w.allPlay.losses}` +
        `  median ${n(w.leagueMedian)}  optimal ${n(l?.optimal)} eff ${pct(l?.efficiency)}` +
        `${l?.flippable ? "  << FLIPPABLE" : ""}` +
        `${l?.qbDelta ? `  qb: started ${l.startedQb?.player} ${n(l.startedQb?.points)}, best ${l.bestQb?.player} ${n(l.bestQb?.points)} (${n(l.qbDelta)})` : ""}`
    );
  }

  console.log(
    `\nDRAFT  ${ret.drafted} picks, ${ret.retained} held (${pct(ret.retentionRate)}), keepers ${ret.keepersRetained}/${ret.keepers}`
  );
  for (const r of ret.rows) {
    const board = draft?.picks.find((p) => p.manager === slug && p.pick === r.pick);
    console.log(
      `  rd${String(r.round).padStart(2)} pk${String(r.pick).padStart(3)} ${r.position.padEnd(3)} ${r.player.padEnd(22)}` +
        `${r.keeper ? " KEEPER" : "       "} ${r.posRank !== null ? `${r.position}${r.posRank}`.padEnd(7) : "unranked"} ${n(r.fantasyPoints, 1).padStart(6)}  ${r.retained ? "HELD" : "GONE"}${board?.nflTeam ? `  ${board.nflTeam}` : ""}` +
        (() => {
          const g = pickGrades.find((x) => x.pick === r.pick);
          if (!g) return "";
          if (!g.grade) return "   -  (ungraded)";
          const verdict = `   ${g.grade}  ${g.position}${g.takenAtPosition}->${g.position}${g.finishedAtPosition} (${g.delta > 0 ? "+" : ""}${g.delta})`;
          if (!["C", "D", "F"].includes(g.grade)) return verdict;
          if (!g.alternative) return `${verdict}  [nothing better was there]`;
          const a = g.alternative;
          return `${verdict}  [${a.player} went ${a.picksLater} later, +${n(a.pointsGained, 1)}]`;
        })()
    );
  }
  const bestPick = standoutPicks(pickGrades);
  if (bestPick.best)
    console.log(`  BEST PICK:  ${bestPick.best.player} (+${bestPick.best.delta} places, grade ${bestPick.best.grade})`);
  if (bestPick.worst)
    console.log(`  WORST PICK: ${bestPick.worst.player} (${bestPick.worst.delta} places, grade ${bestPick.worst.grade})`);

  console.log(
    `\nROSTER  ${rv.startable.length} top-${review.standings.length} finishes, ${rv.known}/${rv.total} priced`
  );
  console.log(`  best RB/WR/TE: ${rv.bestSkill.map((r) => `${r.position}${r.posRank} ${r.player}`).join(" · ") || "—"}`);
  console.log(`  top skill scorer: ${rv.topScoringSkill ? `${rv.topScoringSkill.player} ${n(rv.topScoringSkill.fantasyPoints, 1)}` : "—"}`);
  for (const r of [...rv.rows].sort((a, b) => (b.fantasyPoints ?? -1) - (a.fantasyPoints ?? -1)))
    console.log(
      `  ${r.position.padEnd(3)} ${r.player.padEnd(22)} ${r.posRank !== null ? `${r.position}${r.posRank}`.padEnd(7) : "unranked"} ${n(r.fantasyPoints, 1).padStart(6)}`
    );

  console.log(
    `\nTURNOVER  ${partial ? "≥" : ""}${to.loggedMoves} logged, ${partial ? "≥" : ""}${to.adds} adds (${to.waiverClaims} waiver, ${to.freeAgentAdds} FA), ${to.drops} drops, ${to.addsRetained}/${to.adds} adds held`
  );
  if (partial) console.log(`  PARTIAL CAPTURE: ${partial.reason}`);
  for (const g of moveGrades) {
    const move = `${g.added ? "+" + g.added : ""}${g.added && g.dropped ? " / " : ""}${g.dropped ? "-" + g.dropped : ""}`;
    const verdict = g.grade
      ? `${g.grade}  net ${g.net > 0 ? "+" : ""}${n(g.net, 1)} (gained ${n(g.gained, 1)}, lost ${n(g.lost, 1)})`
      : `-  ${g.unresolved ?? "ungraded"}`;
    console.log(`  ${g.date} ${g.type.padEnd(7)} ${move.padEnd(44)} ${verdict}`);
  }
  const bestMove = standoutMoves(moveGrades);
  if (bestMove.best)
    console.log(`  BEST MOVE:  +${bestMove.best.added} (net +${n(bestMove.best.net, 1)}, grade ${bestMove.best.grade})`);
  if (bestMove.worst)
    console.log(`  WORST MOVE: ${bestMove.worst.dropped ? "-" + bestMove.worst.dropped : "+" + bestMove.worst.added} (net ${n(bestMove.worst.net, 1)}, grade ${bestMove.worst.grade})`);

  console.log("\nCAREER");
  for (const s of getManagerSeasonBreakdowns(slug))
    console.log(
      `  ${s.year} ${s.teamName.padEnd(26)} ${s.wins}-${s.losses} rank ${s.rank} PF ${n(s.pointsFor)} ${s.playoffResult ?? ""}`
    );
  console.log(
    `  ${year} ${st.team.padEnd(26)} ${m.wins}-${m.losses} rank ${m.rank} PF ${n(m.pointsFor)} (regular season only)`
  );
}
