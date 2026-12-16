import type { Metadata } from "next";
import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import Container from "@/components/Container";
import { getReviewRoster, listReviewYears } from "@/lib/season-review";

export const metadata: Metadata = {
  title: "Season Reviews",
  description:
    "Year-end reviews for every manager in Greybushes & Chili Dogs: the record, the schedule luck, the draft and the lineup card.",
};

export default function ReviewsIndexPage() {
  const years = listReviewYears();

  return (
    <>
      <PageHeader
        eyebrow="The Annual"
        title="Season Reviews"
        subtitle="One review per manager per season: what the record was, what it should have been, and which of it was anyone's fault."
      />

      <Container>
        {years.length === 0 ? (
          <p className="border border-rule bg-surface px-4 py-6 text-ink-soft">
            No seasons have been reviewed yet.
          </p>
        ) : (
          <ul className="space-y-4">
            {years.map((year) => {
              const roster = getReviewRoster(year);
              const written = roster.filter((r) => r.hasReview).length;

              return (
                <li key={year}>
                  <Link
                    href={`/reviews/${year}`}
                    className="flex items-baseline justify-between gap-4 border border-rule bg-surface px-4 py-4 transition-colors hover:border-ink"
                  >
                    <div>
                      <p className="font-[family-name:var(--wire-display)] text-[28px] font-extrabold uppercase leading-none tracking-[0.01em] text-ink">
                        {year}
                      </p>
                      <p className="mt-1 font-[family-name:var(--wire-mono)] text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                        {written} of {roster.length} reviews written
                      </p>
                    </div>
                    <span className="font-[family-name:var(--wire-mono)] text-[11px] uppercase tracking-[0.1em] text-result">
                      Read &rarr;
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Container>
    </>
  );
}
