import type { Grade } from "@/lib/review-grades";

/**
 * A letter grade for one decision.
 *
 * Null is rendered as a dash rather than an F. A move or a pick the data
 * cannot place is not a bad one, and the two must never look alike — a dash
 * invites the reader to wonder, where an F asserts something nobody checked.
 * The reason rides along in the title so it is available on hover without
 * putting a paragraph in a table cell.
 */
export default function GradeBadge({
  grade,
  title,
}: {
  grade: Grade | null;
  title?: string;
}) {
  const tone =
    grade === "A"
      ? "border-money/50 bg-money/15 text-money"
      : grade === "B"
        ? "border-money/30 bg-money/5 text-money"
        : grade === "C"
          ? "border-rule bg-paper text-ink-muted"
          : grade === "D"
            ? "border-result/30 bg-result/5 text-result"
            : grade === "F"
              ? "border-result/50 bg-result/15 text-result"
              : "border-rule bg-paper text-ink-faint";

  return (
    <span
      title={title}
      className={`inline-block min-w-[1.6rem] border px-1 py-0.5 text-center font-[family-name:var(--wire-display)] text-[12px] font-extrabold leading-none ${tone}`}
    >
      {grade ?? "—"}
    </span>
  );
}
