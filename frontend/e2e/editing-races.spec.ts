import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Owner password").fill("browser-only-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Problem library", exact: true }),
  ).toBeVisible();
});

async function editor(page: Page, isMobile: boolean) {
  await page.goto("/problems/concatenation-of-array");
  if (isMobile) await page.getByRole("button", { name: /^Solutions/ }).click();
  await page.getByRole("button", { name: "Add solution", exact: true }).click();
}

test("a delayed formatter preserves thoughts and metadata edited meanwhile", async ({
  page,
  isMobile,
}) => {
  await page.addInitScript(() => {
    (window as any).Worker = class {
      onmessage: any;
      postMessage(request: any) {
        (window as any).finishFormat = () =>
          this.onmessage?.({ data: { code: request.code + "\n// formatted" } });
      }
      terminate() {}
    };
  });
  await editor(page, isMobile);
  await page
    .getByLabel("Programming language", { exact: true })
    .selectOption("JavaScript");
  await page.getByLabel("Solution code", { exact: true }).fill("const value=1");
  await page.getByRole("button", { name: "Format code", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Formatting…", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("textbox", { name: "Solution thoughts", exact: true })
    .fill("New thoughts while formatting");
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await page
    .getByLabel("Title", { exact: true })
    .fill("New title while formatting");
  await page.evaluate(() => (window as any).finishFormat());
  await expect(page.getByLabel("Solution code", { exact: true })).toHaveValue(
    "const value=1\n// formatted",
  );
  await expect(
    page.getByRole("textbox", { name: "Solution thoughts", exact: true }),
  ).toHaveValue("New thoughts while formatting");
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(
    "New title while formatting",
  );
  const stored = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("patterna.solution-draft.v1.1")!).draft,
  );
  expect(stored.thoughts).toBe("New thoughts while formatting");
  expect(stored.title).toBe("New title while formatting");
});

test("an old lazy-load response cannot hide newly restored solutions", async ({
  page,
  isMobile,
}) => {
  let release!: () => void;
  let received!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const seen = new Promise<void>((resolve) => {
    received = resolve;
  });
  let first = true;
  await page.route("**/api/problems/1/solutions", async (route) => {
    if (route.request().method() !== "GET" || !first) return route.continue();
    first = false;
    const response = await route.fetch();
    received();
    await hold;
    await route.fulfill({ response });
  });
  await page.goto("/problems/concatenation-of-array");
  await seen;
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Patterna home" })
    .click();
  const backup = await (await page.request.get("/api/data/export")).json();
  const title = `Restored during loading ${test.info().project.name} ${crypto.randomUUID().slice(0, 8)}`;
  backup.solutions.push({
    id: crypto.randomUUID(),
    problemId: 1,
    version: 1,
    title,
    language: "",
    approach: "",
    timeComplexity: "",
    spaceComplexity: "",
    code: "return 1",
    thoughts: "",
    createdAt: "2026-12-01T12:00:00Z",
    updatedAt: "2026-12-01T12:00:00Z",
  });
  await page.getByRole("button", { name: "Your data", exact: true }).click();
  await page.getByLabel("Choose backup", { exact: false }).setInputFiles({
    name: "restore.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await page
    .getByRole("button", { name: "Restore missing records", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Restore completed", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Working…", { exact: true })).toHaveCount(0);
  release();
  await page.getByRole("button", { name: "Close your data" }).click();
  await page
    .getByRole("link", { name: "Concatenation of Array", exact: true })
    .click();
  if (isMobile) await page.getByRole("button", { name: /^Solutions/ }).click();
  await expect(
    page.getByRole("button", { name: title, exact: true }),
  ).toBeVisible();
});
