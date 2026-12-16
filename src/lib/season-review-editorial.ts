import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import logger from "@/lib/logger";

/**
 * Editorial copy for a season review, kept apart from the data.
 *
 * The numbers are transcribed facts and the commentary is opinion; mixing them
 * into one file would mean editing a dataset to change a joke. The copy lives
 * in MDX, loaded the same way `src/lib/articles.ts` loads articles, so the
 * commissioner can rewrite a verdict without touching anything that a test
 * asserts on.
 */

export interface ReviewEditorial {
  year: number;
  slug: string;
  /** Headline for the review. Falls back to a generated one when absent. */
  headline?: string;
  /** The standfirst under the headline. */
  standfirst?: string;
  /** One-line verdict, pulled out as a pull quote. */
  verdict?: string;
  author?: string;
  date?: string;
  /**
   * Whether this review has been released.
   *
   * Reviews are published by hand, one at a time, so that each one gets its own
   * moment in the group chat instead of six landing at once. A file arriving on
   * main is the release; `published: false` is how a finished review waits its
   * turn in the repo without being readable. Absent means published, so a new
   * season's copy goes live the moment it is pushed and nobody has to remember
   * a flag to make that happen.
   */
  published: boolean;
  content: string;
}

const REVIEWS_CONTENT_DIR = path.join(process.cwd(), "src", "content", "reviews");

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

export function getReviewEditorial(
  year: number,
  slug: string
): ReviewEditorial | null {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;

  const file = path.join(REVIEWS_CONTENT_DIR, String(year), `${slug}.mdx`);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf-8");
  } catch {
    logger.debug({ file }, "no editorial copy for review");
    return null;
  }

  try {
    const { data, content } = matter(raw);
    return {
      year,
      slug,
      headline: str(data.headline),
      standfirst: str(data.standfirst),
      verdict: str(data.verdict),
      author: str(data.author),
      date: str(data.date) ?? (data.date instanceof Date ? data.date.toISOString().slice(0, 10) : undefined),
      published: data.published !== false,
      content,
    };
  } catch (err) {
    logger.error({ file, err }, "failed to parse review frontmatter");
    return null;
  }
}

/**
 * Whether a manager's review is written *and* released.
 *
 * A missing editorial file counts as unreleased. The review page renders its
 * seven computed sections straight from the dataset, so without this check a
 * manager's page would go live the moment the data landed — readable, complete
 * and entirely unannounced, days before anyone meant to publish it.
 */
export function isReviewPublished(year: number, slug: string): boolean {
  return getReviewEditorial(year, slug)?.published === true;
}

/** Manager slugs with editorial copy written for a given year. */
export function listEditorialSlugs(year: number): string[] {
  try {
    return fs
      .readdirSync(path.join(REVIEWS_CONTENT_DIR, String(year)))
      .filter((f) => f.endsWith(".mdx") || f.endsWith(".md"))
      .map((f) => f.replace(/\.mdx?$/i, ""))
      .sort();
  } catch {
    return [];
  }
}
