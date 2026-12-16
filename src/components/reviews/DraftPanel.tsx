import type { DraftRetention } from "@/lib/season-metrics";
import type { GradedPick } from "@/lib/review-grades";
import { POS_COLORS } from "@/lib/positions";
import GradeBadge from "@/components/reviews/GradeBadge";

/**
 * The draft board and what survived it.
 *
 * Keepers are marked and counted apart from the rest. A keeper was never a
 * choice at that slot — the round it occupies is a cost, not a selection — so
 * counting it as a pick that worked out would flatter every manager who kept
 * anybody.
 *
 * The grade asks a narrower question than the finish does: not how good the
 * player turned out to be, but how he did against the players taken around him
 * at his position. A keeper is graded like anything else and still carries its
 * tag, because a round-16 keeper slot is a league rule rather than a price, and
 * keepers do grade high as a group.
 */
export default function DraftPanel({
  retention,
  grades,
}: {
  retention: DraftRetention;
  /** Graded picks for this manager, matched to the board by overall pick. */
  grades?: GradedPick[];
}) {
  const byPick = new Map((grades ?? []).map((g) => [g.pick, g]));

  return (
    <div className="border border-rule bg-surface">
      <div className="grid grid-cols-3 border-b border-rule">
        <Figure label="Picks" value={String(retention.drafted)} />
        <Figure
          label="Still rostered"
          value={`${retention.retained}/${retention.drafted}`}
          note={
            retention.retentionRate != null
              ? `${Math.round(retention.retentionRate * 100)}%`
              : undefined
          }
        />
        <Figure
          label="Keepers"
          value={`${retention.keepersRetained}/${retention.keepers}`}
          note="kept, retained"
        />
      </div>

      <table className="w-full border-collapse text-left">
        <caption className="sr-only">Draft picks and whether each is still on the roster</caption>
        <thead>
          <tr className="border-b border-ink">
            <th scope="col" className="px-3 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Rd
            </th>
            <th scope="col" className="hidden px-2 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted sm:table-cell">
              Pick
            </th>
            <th scope="col" className="px-2 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Pos
            </th>
            <th scope="col" className="px-2 py-2 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Player
            </th>
            <th scope="col" className="hidden px-2 py-2 text-right font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted sm:table-cell">
              Finished
            </th>
            <th scope="col" className="px-3 py-2 text-right font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
              Status
            </th>
            {byPick.size > 0 && (
              <th scope="col" className="px-3 py-2 text-right font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] text-ink-muted">
                Grade
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {retention.rows.map((row) => (
            <tr key={`${row.round}-${row.pick}`} className="border-b border-rule last:border-b-0">
              <td className="px-3 py-1.5 font-[family-name:var(--wire-mono)] text-[11px] tabular-nums text-ink-muted">
                {row.round}
              </td>
              <td className="hidden px-2 py-1.5 font-[family-name:var(--wire-mono)] text-[11px] tabular-nums text-ink-faint sm:table-cell">
                {row.pick}
              </td>
              <td className="px-2 py-1.5">
                <span
                  className={`inline-block border px-1.5 py-0.5 font-[family-name:var(--wire-mono)] text-[10px] uppercase ${
                    POS_COLORS[row.position] ?? "border-rule bg-paper text-ink-soft"
                  }`}
                >
                  {row.position}
                </span>
              </td>
              <td className="px-2 py-1.5 text-[14px] text-ink">
                {row.player}
                {row.keeper && (
                  <span className="ml-2 border border-record/40 bg-record/10 px-1.5 py-0.5 font-[family-name:var(--wire-mono)] text-[9px] uppercase tracking-[0.1em] text-record">
                    Keeper
                  </span>
                )}
                {/* Only shown where the pick came in at C or worse and somebody
                    better at the same position went inside the next twelve
                    picks. No line means no better player was actually there,
                    which is a defence of the pick rather than a gap. */}
                {alternativeFor(byPick.get(row.pick)) && (
                  <span className="mt-0.5 block font-[family-name:var(--wire-mono)] text-[10px] leading-tight text-ink-faint">
                    {alternativeFor(byPick.get(row.pick))}
                  </span>
                )}
              </td>
              {/* Where the pick finished league-wide. Blank, not zero, when
                  the player was not in the supplied season-finish data: an
                  unknown finish is not a bad one. */}
              <td className="hidden px-2 py-1.5 text-right text-[13px] tabular-nums sm:table-cell">
                {row.posRank != null ? (
                  <>
                    <span className="text-ink">
                      {row.position}
                      {row.posRank}
                    </span>
                    {row.fantasyPoints != null && (
                      <span className="ml-1.5 text-ink-faint">
                        {row.fantasyPoints.toFixed(1)}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-ink-faint">&mdash;</span>
                )}
              </td>
              <td
                className={`px-3 py-1.5 text-right font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.1em] ${
                  row.retained ? "text-money" : "text-ink-faint"
                }`}
              >
                {row.retained ? "Held" : "Gone"}
              </td>
              {byPick.size > 0 && (
                <td className="px-3 py-1.5 text-right">
                  <GradeBadge
                    grade={byPick.get(row.pick)?.grade ?? null}
                    title={gradeTitle(byPick.get(row.pick))}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Plain-English note explaining a pick's grade, shown on hover. */
/**
 * "Chuba Hubbard went 4 picks later, +358.4" — the best player at the same
 * position taken inside the next twelve picks, which is to say one he could
 * actually have had.
 *
 * Shown only for C, D and F. A pick graded A or B does not need second-
 * guessing, and a pick with no alternative is left silent on purpose.
 */
function alternativeFor(pick?: GradedPick): string | undefined {
  if (!pick?.alternative || !pick.grade) return undefined;
  if (!["C", "D", "F"].includes(pick.grade)) return undefined;
  const { player, picksLater, pointsGained } = pick.alternative;
  const later = picksLater === 1 ? "1 pick later" : `${picksLater} picks later`;
  return `${player} went ${later}, +${pointsGained.toFixed(1)}`;
}

function gradeTitle(pick?: GradedPick): string | undefined {
  if (!pick) return undefined;
  if (!pick.grade) return pick.unresolved;
  const places =
    pick.delta === 0
      ? "finished exactly where he was taken"
      : pick.delta > 0
        ? `beat his draft slot by ${pick.delta} ${pick.delta === 1 ? "place" : "places"}`
        : `missed his draft slot by ${-pick.delta} ${pick.delta === -1 ? "place" : "places"}`;
  return `${pick.position}${pick.takenAtPosition} off the board, finished ${pick.position}${pick.finishedAtPosition} of those drafted — ${places}.`;
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-r border-rule px-4 py-3 last:border-r-0">
      <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.12em] text-ink-muted">
        {label}
      </p>
      <p className="mt-1 font-[family-name:var(--wire-display)] text-2xl font-extrabold tabular-nums text-ink">
        {value}
      </p>
      {note && (
        <p className="font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.06em] text-ink-faint">
          {note}
        </p>
      )}
    </div>
  );
}
