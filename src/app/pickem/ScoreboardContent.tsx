import Container from "@/components/Container";
import { Card } from "@/components/Card";
import SectionHeading from "@/components/SectionHeading";
import EmptyState from "@/components/EmptyState";
import pickemData from "@/data/pickem.json";
import {
  buildOutlook,
  buildScoreboard,
  type PickemData,
  type WinPath,
} from "@/lib/pickem";

const data = pickemData as PickemData;
const { rows, decided, gameCount, actualTotal, complete, problems } =
  buildScoreboard(data);

const outlook = buildOutlook(data);
const out = new Set(outlook.eliminated);
const pathFor = new Map(outlook.paths.map((p) => [p.name, p]));

const leaders = rows.filter((r) => r.rank === 1);

/**
 * When a game goes against the whole room, every card is level and naming all
 * twelve "leaders" says nothing. Call that out as level instead.
 */
const allLevel = rows.length > 1 && leaders.length === rows.length;

/** A tick, a cross, or an en-dash for a game that has not finished. */
function Mark({ value }: { value: boolean | null }) {
  if (value === null) {
    return (
      <span className="text-ink-faint" title="Not final yet">
        &ndash;
      </span>
    );
  }
  return value ? (
    <span className="text-result" title="Right">
      &#10003;
    </span>
  ) : (
    <span className="text-ink-faint" title="Wrong">
      &#10007;
    </span>
  );
}

/** "A", "A and B", "A, B and C" — a list that reads like a sentence. */
function sentenceList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/**
 * What a manager still needs, as one line of English. Naming the teams that
 * have to win is the whole answer for most cards; only a card whose hopes rest
 * on a particular mix of results needs its combinations spelled out.
 */
function needLine(path: WinPath): string {
  if (path.certain) return "Has it won whatever happens";
  if (path.needs.length > 0) {
    return `Needs ${sentenceList(path.needs.map((n) => n.team))} to win`;
  }
  const combos = path.combos.map((c) => sentenceList(c.map((n) => n.team)));
  return `Needs ${combos.join(", or ")}`;
}

export default function ScoreboardContent() {
  if (decided === 0 && problems.length === 0) {
    return (
      <Container>
        <EmptyState
          title="Nothing settled yet"
          description="Picks get marked right or wrong here as soon as a game is beyond doubt. Scores are below."
        />
      </Container>
    );
  }

  return (
    <Container>
      <SectionHeading
        title="Who is winning"
        note={
          complete
            ? `Final \u00B7 ties go to whoever came closest to ${actualTotal?.toFixed(2)}`
            : `${decided} of ${gameCount} games settled`
        }
      />

      {problems.length > 0 && (
        <div className="mb-6 border-l-2 border-result bg-surface px-4 py-3">
          <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.14em] text-result">
            Check the results in pickem.json
          </p>
          <ul className="mt-1 space-y-1">
            {problems.map((p) => (
              <li
                key={p}
                className="font-[family-name:var(--wire-body)] text-[15px] text-ink"
              >
                {p}
              </li>
            ))}
          </ul>
        </div>
      )}

      {leaders.length > 0 && decided > 0 && (
        <div className="mb-6 border-l-2 border-result bg-surface px-4 py-3">
          <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.14em] text-result">
            {allLevel
              ? "All level"
              : complete
                ? leaders.length > 1
                  ? "Joint winners"
                  : "Winner"
                : "Leading"}
          </p>
          <p className="mt-1 font-[family-name:var(--wire-body)] text-[15px] text-ink">
            {allLevel
              ? `Every card is ${leaders[0].correct} of ${decided}`
              : `${sentenceList(leaders.map((l) => l.name))} at ${leaders[0].correct} of ${decided}`}
            {complete
              ? `, with the real total at ${actualTotal?.toFixed(2)}.`
              : `, with ${gameCount - decided} still to play.`}
            {complete && leaders.length > 1 && (
              <>
                {" "}
                They finished the same distance off it, so the tiebreaker
                cannot separate them and they share the week.
              </>
            )}
          </p>
        </div>
      )}

      {/*
        One row per manager, and on a phone the only columns that matter are
        the name and the score. The per-game ticks are detail, so they drop
        away rather than forcing the table sideways out of view.
      */}
      <Card className="overflow-hidden" variant="scoreboard">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b-2 border-ink">
              <th
                scope="col"
                className="px-3 py-3 font-[family-name:var(--wire-display)] text-[11px] uppercase tracking-[0.1em] text-ink"
              >
                #
              </th>
              <th
                scope="col"
                className="px-3 py-3 font-[family-name:var(--wire-display)] text-[11px] uppercase tracking-[0.1em] text-ink"
              >
                Manager
              </th>
              {data.games.map((game) => (
                <th
                  key={game.id}
                  scope="col"
                  className="hidden w-10 px-1 py-3 text-center font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.08em] text-ink-muted sm:table-cell"
                >
                  G{game.id}
                </th>
              ))}
              <th
                scope="col"
                className="px-3 py-3 text-right font-[family-name:var(--wire-display)] text-[11px] uppercase tracking-[0.1em] text-ink"
              >
                Right
              </th>
              <th
                scope="col"
                className="hidden px-3 py-3 text-right font-[family-name:var(--wire-display)] text-[11px] uppercase tracking-[0.1em] text-ink sm:table-cell"
              >
                Tiebreaker
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const path = pathFor.get(row.name);
              return (
                <tr key={row.name} className="border-b border-rule">
                  <td className="px-3 py-2.5 align-top font-[family-name:var(--wire-mono)] text-[12px] text-ink-muted">
                    {row.rank}
                  </td>
                  <th
                    scope="row"
                    className={`px-3 py-2.5 text-left align-top font-[family-name:var(--wire-display)] text-[14px] font-bold uppercase tracking-[0.02em] ${
                      out.has(row.name) ? "text-ink-faint" : "text-ink"
                    }`}
                  >
                    {row.name}
                    {/*
                      "Out" is a thing to say while the week is still running.
                      Once it is final, everyone below the top is out by
                      definition and the tag is just noise on eleven rows.
                    */}
                    {out.has(row.name) && !complete && (
                      <span
                        title="Cannot finish on top however the rest of the week goes"
                        className="ml-2 font-[family-name:var(--wire-mono)] text-[10px] font-normal uppercase tracking-[0.12em] text-ink-faint"
                      >
                        Out
                      </span>
                    )}
                    {path && !complete && (
                      <span className="mt-0.5 block font-[family-name:var(--wire-body)] text-[13px] font-normal normal-case tracking-normal text-ink-soft">
                        {needLine(path)}
                      </span>
                    )}
                  </th>
                  {row.marks.map((mark, i) => (
                    <td
                      key={data.games[i].id}
                      className="hidden px-1 py-2.5 text-center align-top font-[family-name:var(--wire-mono)] text-[13px] sm:table-cell"
                    >
                      <Mark value={mark} />
                    </td>
                  ))}
                  <td className="px-3 py-2.5 text-right align-top font-[family-name:var(--wire-mono)] text-[14px] font-semibold text-ink">
                    {row.correct}
                    <span className="text-ink-faint">/{decided}</span>
                  </td>
                  <td className="hidden px-3 py-2.5 text-right align-top font-[family-name:var(--wire-mono)] text-[13px] text-ink-muted sm:table-cell">
                    {row.predicted}
                    {row.tiebreakerDiff !== null && (
                      <span className="ml-2 text-ink-faint">
                        off by {row.tiebreakerDiff.toFixed(2)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      {outlook.unanimous.length > 0 && !complete && (
        <p className="mt-3 font-[family-name:var(--wire-body)] text-[13px] leading-[1.5] text-ink-muted">
          {sentenceList(outlook.unanimous.map((g) => `Game ${g.id}`))}{" "}
          {outlook.unanimous.length === 1 ? "does" : "do"} not matter to the
          order: every card picked the same way, so{" "}
          {outlook.unanimous.length === 1 ? "it moves" : "they move"} everyone
          together.
        </p>
      )}
    </Container>
  );
}
