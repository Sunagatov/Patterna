import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page
    .getByLabel("Owner password")
    .fill(process.env.PATTERNA_BROWSER_PASSWORD ?? "browser-only-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Problem library", exact: true }),
  ).toBeVisible();
});

test("a closed-page draft can be recovered on desktop and phone", async ({
  page,
  context,
  isMobile,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/problems/concatenation-of-array");
  if (isMobile) await page.getByRole("button", { name: /^Solutions/ }).click();
  const code = "function recoverMe() { return 'λ 😀'; }";
  await page.getByLabel("Solution code", { exact: true }).fill(code);
  await expect(
    page.getByText("Draft protected on this device.", { exact: false }),
  ).toBeVisible();
  await page.close();
  const reopened = await context.newPage();
  reopened.on("pageerror", (error) => errors.push(error.message));
  await reopened.goto("/problems/concatenation-of-array");
  await expect(
    reopened.getByRole("button", { name: "Restore draft", exact: true }),
  ).toBeVisible();
  await reopened
    .getByRole("button", { name: "Restore draft", exact: true })
    .click();
  await expect(
    reopened.getByLabel("Solution code", { exact: true }),
  ).toBeVisible();
  await expect(
    reopened.getByLabel("Solution code", { exact: true }),
  ).toHaveValue(code);
  expect(errors).toEqual([]);
});

test("unavailable device storage does not block explicit saves", async ({
  page,
  isMobile,
}, info) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new DOMException("Storage unavailable", "SecurityError");
    };
  });
  await page.goto("/problems/concatenation-of-array");
  if (
    isMobile &&
    (await page.getByRole("button", { name: /^Solutions/ }).isVisible())
  )
    await page.getByRole("button", { name: /^Solutions/ }).click();
  const code = `function explicitSave() { return '${info.project.name}'; }`;
  await page.getByLabel("Solution code", { exact: true }).fill(code);
  await expect(
    page.getByRole("alert").filter({ hasText: "Could not protect this draft" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Save solution", exact: true })
    .click();
  await expect(
    page.getByText("Solution saved.", { exact: true }),
  ).toBeVisible();
});

test("personal data can be previewed and restored through the interface", async ({
  page,
}) => {
  const response = await page.request.get("/api/data/export");
  expect(response.ok()).toBeTruthy();
  const backup = await response.json();
  await page.getByRole("button", { name: "Your data", exact: true }).click();
  await page.getByLabel("Choose backup", { exact: false }).setInputFiles({
    name: "patterna-backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(
    page.getByRole("heading", { name: "Restore preview", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Restore missing records", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Restore completed", exact: true }),
  ).toBeVisible();
});

test("a delayed review response preserves a newer solved date", async ({
  page,
}) => {
  let releaseReview!: () => void;
  let reviewReceived!: () => void;
  const held = new Promise<void>((resolve) => {
    releaseReview = resolve;
  });
  const received = new Promise<void>((resolve) => {
    reviewReceived = resolve;
  });
  await page.route("**/api/problems/1/progress", async (route) => {
    if ("needsReview" in route.request().postDataJSON()) {
      const response = await route.fetch();
      const previous = await response.json();
      reviewReceived();
      await held;
      // This response represents the snapshot before the concurrent status save.
      await route.fulfill({
        response,
        json: { ...previous, firstSolvedAt: null, statusChangedAt: null },
      });
    } else {
      await route.continue();
    }
  });
  await page.goto("/problems/concatenation-of-array");
  const review = page.getByRole("button", {
    name: "Needs review",
    exact: true,
  });
  await review.click();
  await received;
  await page
    .getByRole("combobox", {
      name: "Status for Concatenation of Array",
      exact: true,
    })
    .selectOption("Solved");
  await page.getByRole("button", { name: /^Practice history/ }).click();
  await expect(page.getByText(/^First known solved date:/)).toBeVisible();
  releaseReview();
  await expect(review).toBeEnabled();
  await expect(page.getByText(/^First known solved date:/)).toBeVisible();
  await expect(page.getByText("First solved date is unknown.")).toHaveCount(0);
});
