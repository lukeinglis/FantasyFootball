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
      content,
    };
  } catch (err) {
    logger.error({ file, err }, "failed to parse review frontmatter");
    return null;
  }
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
