import { test, expect } from "@playwright/test";

test.describe("Season Reviews", () => {
  test("navigates from the index to a manager's review", async ({ page }) => {
    await page.goto("/reviews");
    await expect(page.getByTestId("page-title")).toHaveText("Season Reviews");

    await page.getByRole("link", { name: /2026/ }).first().click();
    await expect(page).toHaveURL(/\/reviews\/2026$/);
    await expect(page.getByTestId("page-title")).toHaveText("2026 in Review");

    await page.getByRole("link", { name: /Rob/ }).first().click();
    await expect(page).toHaveURL(/\/reviews\/2026\/rob$/);
  });

  test("shows the season's headline numbers on a review", async ({ page }) => {
    await page.goto("/reviews/2026/rob");

    // The record and the finish are the two facts the page exists to deliver.
    // Both appear more than once by design — the headline strip, the career
    // table and the luck table all carry them — so these match the first.
    await expect(page.getByText("4–10").first()).toBeVisible();
    await expect(page.getByText("2327.24").first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "The season, week by week" })
    ).toBeVisible();
  });

  test("marks managers without a review as pending rather than linking them", async ({
    page,
  }) => {
    await page.goto("/reviews/2026");

    await expect(page.getByText("Review pending").first()).toBeVisible();
    await expect(
      page.locator('a[href="/reviews/2026/austin"]')
    ).toHaveCount(0);
  });

  test("404s a review that is written but not yet released", async ({ page }) => {
    // Austin's verdict is finished and committed with `published: false`. The
    // page must 404 outright, not merely go unlinked: the data alone renders a
    // complete review, so a guessable URL is a published review.
    const response = await page.goto("/reviews/2026/austin");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("The Year After 13-1")).toHaveCount(0);
  });

  test("404s a manager who is still playing", async ({ page }) => {
    // Ross finished first and is alive in the playoffs. His review does not
    // exist and his season is not over, but every input the page reads — the
    // standings row, the lineups, the finishes — is already in the repository.
    const response = await page.goto("/reviews/2026/ross");
    expect(response?.status()).toBe(404);
    await expect(page.getByText("2876.07")).toHaveCount(0);
  });

  test("links a manager profile to the review", async ({ page }) => {
    await page.goto("/managers/rob");
    await page.getByRole("link", { name: "2026 Season Review" }).click();
    await expect(page).toHaveURL(/\/reviews\/2026\/rob$/);
  });
});
