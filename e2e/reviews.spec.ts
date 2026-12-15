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
    await expect(page.getByText("4–10")).toBeVisible();
    await expect(page.getByText("2327.24")).toBeVisible();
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

  test("404s a manager whose review has not been written", async ({ page }) => {
    const response = await page.goto("/reviews/2026/austin");
    expect(response?.status()).toBe(404);
  });

  test("links a manager profile to the review", async ({ page }) => {
    await page.goto("/managers/rob");
    await page.getByRole("link", { name: "2026 Season Review" }).click();
    await expect(page).toHaveURL(/\/reviews\/2026\/rob$/);
  });
});
