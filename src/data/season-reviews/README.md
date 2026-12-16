# Season review data

Hand-transcribed league records, one directory per season. These are **not**
public NFL scoring data and they are not pulled from the Yahoo API — Yahoo
changed its Fantasy API permissions and this league's access has not been
reinstated, so every figure here is typed in from a screenshot.

```
2026/
  regular-season.json      # standings + every regular-season matchup
  managers/rob.json        # one file per manager, added as each is transcribed
  playoffs.json            # postseason results; only needed to promote a season
```

Editorial copy lives separately, in `src/content/reviews/<year>/<slug>.mdx`, so a
verdict can be rewritten without touching a dataset that tests assert on.

## Before you commit

```bash
npx tsx scripts/validate-season-review.ts 2026
```

The same checks run in `npm test` (`src/lib/season-review.test.ts`), so a bad
edit fails the suite rather than waiting to be noticed. The load-bearing check
ties the two independently transcribed halves of a file together: every
standings row has to equal the sum of that manager's matchups, and every weekly
starting lineup has to total the score Yahoo already published for that matchup.
A transposed digit almost always breaks one of those.

## Rules

**`null` is not zero.** A `null` score means Yahoo displayed nothing — a bye, or
a blank. A `0` means Yahoo displayed a zero. The optimal-lineup maths excludes
`null` players from the pool entirely rather than treating them as startable
players who happened to score nothing, so normalising these to `0` silently
corrupts every lineup metric. Never do it.

**Never invent a value.** A metric with no underlying data reports nothing. If a
week was not fully visible in the screenshot, leave it out and the page will say
so; do not reconstruct a plausible number.

**Record where numbers came from.** Every file carries a `source` string, and it
is printed on the page. Say plainly which figures were read directly and which
were reconstructed from cumulative totals — a reader comparing against their own
memory of the season is entitled to know which kind they are looking at.

**Keepers are not picks.** A keeper occupies a round as a cost, not as a
selection. Mark `keeper: true` and never count one as an alternative draft
choice that was available at that slot.

**The transaction log is not a move count.** It contains drops and other
actions, and only covers what was on screen. The page labels it "logged moves"
for that reason. Do not reconcile it against Yahoo's counter and "fix" it.

## Field reference

### `regular-season.json`

| Field | Notes |
|---|---|
| `season` | Four-digit year |
| `regularSeasonWeeks` | Weeks before the playoffs begin |
| `source` | Provenance, printed on the page |
| `standings[]` | `manager`, `slug`, `team`, `rank`, `wins`, `losses`, `ties`, `pointsFor`, `pointsAgainst`, `qualified` |
| `matchups[]` | `week`, `manager1`, `manager2`, `points1`, `points2` — managers by slug |

`slug` is the manager's site slug (lowercase first name), and it is what the URL
`/reviews/<year>/<slug>` uses. `qualified` means they made the playoff field and
says nothing about how the postseason went.

Team names come from this file, never from `src/data/members.json` — that file's
team names go stale when managers rename their teams.

### `managers/<slug>.json`

| Field | Notes |
|---|---|
| `draft[]` | `round`, `pick`, `player`, `position`, `keeper` |
| `roster[]` | `player`, `position`, `slot` — the roster as of the review week |
| `transactions[]` | `date` (ISO), `added`, `dropped` (either may be `null`), `type` |
| `lineups[]` | One per week: `week`, `projected`, `starters[]`, `bench[]`, `injuredReserve[]` |

Starters carry a `slot`; the 2026 shape is `QB, RB, RB, WR, WR, WR, TE, FLEX, K,
DEF`, with FLEX taking an RB, WR or TE. A season played under different settings
needs its own `RosterShape` in `src/lib/season-metrics.ts` rather than being
scored against this one.

### `player-season-stats.json` (optional)

Where players finished league-wide, so a review can say whether a roster was
any good rather than only what it scored. Entirely optional: a season without
this file renders normally, minus the "What the roster was worth" section and
the draft table's Finished column.

```json
{
  "season": 2026,
  "asOf": "2026-12-15",
  "source": "where these numbers were read from, and what they do not cover",
  "players": [
    {
      "player": "Dak Prescott",
      "position": "QB",
      "nflTeam": "Dal",
      "posRank": 2,
      "fantasyPoints": 637.33,
      "rosteredBy": "rob"
    }
  ]
}
```

- `player` must match the spelling used in the manager files exactly — the join
  is by name. A near-miss silently shows no finish rather than a wrong one.
- `posRank` is 1-based and league-wide, not a rank within the manager's roster.
- `rosteredBy` is a manager slug from the standings, or `null` for a free agent.
  The validator rejects a slug nobody in the league answers to, and rejects a
  player attributed to one manager while sitting on another's roster.
- `asOf` matters: ranks move while a scoring period is open, and the page
  prints this date next to them.

**Coverage is allowed to be partial.** Add only players you have actually read
a number for. A player who is absent shows an em dash, which is the honest
answer; a player you guessed at shows a number, which is not. If you can only
reach part of the league, do the manager under review first — their whole
roster and their whole draft board.

## What to capture, and in what order

Run `npx tsx scripts/season-coverage.ts` at any point to see what has landed
and what has not. The order below is by cost: the first three are one Yahoo
page each and unlock most of a review; the fourth is the long pole.

| # | Capture | Yahoo page | Cost | Unlocks |
|---|---|---|---|---|
| 1 | Standings & matchups | League → Standings, and each week's scoreboard | one-off | Records, all-play, luck, weekly rank — every league-wide metric |
| 2 | Player season finishes | Players → Player List, filtered per position, sorted by points | ~18 screens | Roster value, draft grades, every cross-manager comparison |
| 3 | Draft board | League → Draft Results | one page | Draft retention and value for all 12 at once |
| 4 | Transaction log | League → Transactions | one page | Turnover for all 12 at once |
| 5 | Weekly lineups | League → Scoreboard, each week's six matchup screens | 6 pages a week | Lineup efficiency, bench points, flippable losses |
| 6 | Playoffs | League → Playoffs, once finished | one page | Final standings, and promotion into canonical history |

Capture 2 carries the ownership column, so **it is also the roster for every
manager** — no separate roster capture is needed. Captures 3 and 4 are
league-wide files, not per-manager, because that is how Yahoo serves them.

Capture 5 is the long pole, but read it from the **matchup** screens rather
than team by team: one screen carries both teams' full rosters, so a season is
`weeks × 6` pages instead of `weeks × 12`. It is also the only capture that
checks itself — each screen shows a team's starter total, which must equal the
score already in `regular-season.json`. A manager's review renders without it,
minus the lineup-card section.

### `draft.json` (optional, league-wide)

```json
{
  "season": 2026,
  "source": "Yahoo League Draft Results, captured <date>",
  "rounds": 16,
  "picks": [
    {
      "manager": "rob",
      "round": 1,
      "pick": 4,
      "slot": 4,
      "player": "Omarion Hampton",
      "position": "RB",
      "keeper": false
    }
  ]
}
```

- `pick` is the **overall** pick number and must be unique across the board;
  the validator rejects a repeat, which is what a misread row looks like. In a
  snake draft the overall number is `(round - 1) × 12 + slot`, so from round
  two on it is not the position within the round — that is `slot`, which is
  optional and not checked for uniqueness.
- Every manager must hold the same number of picks. An uneven board fails.
- `keeper` picks are counted separately and never treated as a choice made at
  that slot.
- If a manager file already carries a `draft` array, the league board wins and
  the per-manager array stays as a fallback for older seasons.

### `transactions.json` (optional, league-wide)

```json
{
  "season": 2026,
  "source": "Yahoo League Transactions, captured <date>",
  "transactions": [
    {
      "manager": "rob",
      "date": "2026-12-09",
      "type": "FA",
      "added": "Jaylen Wright",
      "dropped": "Tank Bigsby"
    }
  ]
}
```

- `date` must be ISO `yyyy-mm-dd`.
- A row that adds nobody and drops nobody is rejected.
- The log contains drops and other actions, so its length is **not** Yahoo's
  move count. Say so wherever it is displayed.

### `lineups.json` (optional, league-wide)

```json
{
  "season": 2026,
  "regularSeasonWeeks": 14,
  "source": "Yahoo weekly matchup screens, captured <date>",
  "lineups": [
    {
      "week": 1,
      "manager": "rob",
      "starters": [
        { "player": "Dak Prescott", "position": "QB", "nflTeam": "Dal",
          "points": 34.07, "slot": "QB" }
      ],
      "bench": [
        { "player": "Courtland Sutton", "position": "WR", "nflTeam": "Den",
          "points": 3.1 }
      ],
      "injuredReserve": []
    }
  ]
}
```

- Starters must be in Yahoo's own slot order, which for 2026 is `QB, RB, RB,
  WR, WR, WR, TE, FLEX, K, DEF`. A different shape is a misread screen, not a
  league that changed its settings midseason.
- **The starters must sum to that team's score in `regular-season.json`.** This
  is the check the whole capture rests on: a mistyped player total has to land
  on a number Yahoo already published, and almost never does.
- A started player always has a number, even `0`. `null` means no displayed
  score — a bye — and belongs only on the bench or on IR. Never write `0` for a
  bye; the optimal-lineup pool excludes nulls and would otherwise treat a
  benched bye as a real zero-point option.
- Every manager needs every week. A gap is a screen nobody captured, and the
  validator says which one.
- Yahoo's own bench total **includes the IR row**, so it is not stored; sum the
  bench yourself if you need it.
- A player's `position` and `nflTeam` must not drift between weeks. When they
  do it is two people typed under one name, or one person typed two ways.
- If a manager file already carries a `lineups` array, both are kept and the
  validator asserts they agree row for row. Two independent transcriptions of
  the same weeks are worth more than one, so do not delete the older copy.

## Promoting a finished season

While a season is in progress its data stays here and the rest of the site is
untouched. `src/data/seasons/` is read wholesale by `src/lib/manager-stats.ts`,
so a file dropped there early changes every manager's personal records and
streaks while their season-by-season table still stops a year earlier.

Once the postseason is transcribed into `playoffs.json`:

```bash
npx tsx scripts/promote-season.ts 2026
npx tsx scripts/compute-records.ts
npm test
```

That writes `src/data/seasons/<year>.json` and `scripts/history-data/<year>.json`
and regenerates `src/data/all-time-records.json`. It refuses to run without
playoff results, so a season cannot be half-counted.

`src/data/history.json` stays a manual edit. It lists completed seasons and
`src/lib/season.ts` derives the current season from its first entry, so adding a
year there moves the whole site forward — that should be a decision, not a side
effect of running a script.
