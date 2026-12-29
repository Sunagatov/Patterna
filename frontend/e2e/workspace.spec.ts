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

test("closing Your data clears the previous file and restore consent", async ({
  page,
}) => {
  const backup = await page.request.get("/api/data/export");
  const open = page.getByRole("button", { name: "Your data", exact: true });
  await open.click();
  await page.getByLabel("Choose backup").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: await backup.body(),
  });
  const restore = page.getByRole("button", { name: "Restore missing records" });
  await expect(restore).toBeVisible();
  await page.keyboard.press("Escape");
  await open.click();
  await expect(restore).toHaveCount(0);
  await expect(page.getByLabel("Choose backup")).toHaveValue("");
});

test("library search, filters and theme work without horizontal overflow", async ({
  page,
  isMobile,
}) => {
  const toggle = page.getByRole("button", { name: /Switch to .* theme/ });
  const startingTheme = await toggle.getAttribute("aria-pressed");
  if (isMobile) await toggle.tap();
  else await toggle.press("Enter");
  await expect(toggle).toHaveAttribute(
    "aria-pressed",
    String(startingTheme !== "true"),
  );
  await page.keyboard.press("Control+k");
  const search = page.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("Concatenation of Array");
  await expect(
    page.getByRole("link", { name: "Concatenation of Array", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Filter problems" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("Concatenation of Array");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Owner password")).toBeVisible();
  expect((await page.request.get("/api/workspace")).status()).toBe(401);
});

test("unexpected sign-out receipt cannot hide an active session", async ({
  page,
}) => {
  await page.route(
    "**/api/session",
    (route) => route.fulfill({ status: 202 }),
    { times: 1 },
  );
  const logout = page.getByRole("button", { name: "Sign out" });
  await logout.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Try again" }),
  ).toBeVisible();
  expect((await page.request.get("/api/workspace")).status()).toBe(200);
  await logout.click();
  await expect(page.getByLabel("Owner password")).toBeVisible();
  expect((await page.request.get("/api/workspace")).status()).toBe(401);
});

test("a partial library response offers retry without displaying incomplete progress", async ({
  page,
}) => {
  await page.route(
    "**/api/workspace*",
    (route) =>
      route.fulfill({ status: 206, json: { problems: [], solutions: [] } }),
    { times: 1 },
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Retry", exact: true })
    .click({ timeout: 5000 });
  await expect(
    page.getByRole("link", { name: "Concatenation of Array", exact: true }),
  ).toBeVisible();
});

test("a preview cannot masquerade as a completed restore", async ({ page }) => {
  const backup = await (await page.request.get("/api/data/export")).json();
  const preview = await page.request.post("/api/data/restore/preview", {
    data: backup,
    headers: { "X-Patterna-Request": "1" },
  });
  expect(preview.status()).toBe(200);
  await page.route(
    "**/api/data/restore",
    (route) => route.fulfill({ response: preview }),
    { times: 1 },
  );
  await page.getByRole("button", { name: "Your data" }).click();
  await page.getByLabel("Choose backup").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  const restore = page.getByRole("button", { name: "Restore missing records" });
  await restore.click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await restore.click();
  await expect(
    page.getByRole("heading", { name: "Restore completed" }),
  ).toBeVisible();
});

test("a large topic expands in batches and filtered practice keeps its scope", async ({
  page,
}) => {
  // Exercise the large single-topic list without changing the shared test catalogue.
  await page.route("**/api/workspace*", async (route) => {
    const response = await route.fetch();
    const workspace = await response.json();
    const template = workspace.problems[0];
    workspace.problems = Array.from({ length: 268 }, (_, index) => ({
      ...template,
      id: 1000 + index,
      lcSlug: "example-" + index,
      title: "Example " + index,
      category: "Uncategorized",
      tags: [],
      listCategories: {},
      difficulty: index === 0 ? "Hard" : "Easy",
      needsReview: true,
    }));
    await route.fulfill({ json: workspace });
  });
  await page.reload();
  await page.getByRole("button", { name: /^Uncategorized/ }).click();
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(6);
  await page.getByRole("button", { name: /Show \d+ more problems/ }).click();
  await expect(rows).toHaveCount(256);
  await page.getByRole("button", { name: "Show 12 more problems" }).click();
  await expect(rows).toHaveCount(268);
  await page.getByRole("button", { name: "Show fewer problems" }).click();
  await expect(rows).toHaveCount(6);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("checkbox", { name: "Hard", exact: true }).check();
  await page.getByRole("button", { name: "Apply filters" }).click();
  await page.getByRole("button", { name: "Show unclassified" }).click();
  await expect(rows).toHaveCount(1);
  await page
    .getByRole("button", { name: "Remove Unclassified filter" })
    .click();
  await expect(
    page.getByRole("button", { name: "Remove Hard filter" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Practise next" }).click();
  await expect(page.getByRole("dialog")).toContainText("1 eligible");
});
