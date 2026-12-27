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

test("recovering a stale draft cannot delete a newer saved version", async ({
  page,
}) => {
  const id = crypto.randomUUID();
  const endpoint = `/api/problems/1/solutions/${id}`;
  const content = {
    title: "Concurrent edit",
    language: "",
    approach: "",
    timeComplexity: "",
    spaceComplexity: "",
    code: "first",
    thoughts: "",
  };
  for (const [version, code] of ["first", "newer"].entries()) {
    const response = await page.request.put(endpoint, {
      headers: { "X-Patterna-Request": "1" },
      data: { ...content, code, version },
    });
    expect(response.ok()).toBeTruthy();
  }
  await page.evaluate(
    ({ id, content }) => {
      localStorage.setItem(
        "patterna.solution-draft.v1.1",
        JSON.stringify({
          solutionId: id,
          newId: crypto.randomUUID(),
          writerId: crypto.randomUUID(),
          savedAt: new Date().toISOString(),
          baseVersion: 1,
          draft: { ...content, code: "unsaved" },
        }),
      );
    },
    { id, content },
  );
  await page.goto("/problems/concatenation-of-array");
  await page.getByRole("button", { name: "Restore draft" }).click();
  await expect(page.getByLabel("Solution code", { exact: true })).toHaveValue(
    "unsaved",
  );
  await expect(
    page.getByRole("button", { name: "Delete selected solution" }),
  ).toBeDisabled();
});

test("retrying a timed-out practice save records the session only once", async ({
  page,
}) => {
  await page.goto("/problems/concatenation-of-array");
  await page.getByRole("button", { name: "Log practice", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const log = dialog.getByRole("button", { name: "Log practice" });
  const attempts: string[] = [];
  await page.route("**/api/problems/1/practices/*", async (route) => {
    attempts.push(route.request().url());
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    if (attempts.length === 1)
      await route.fulfill({ status: 408, json: { detail: "Timed out" } });
    else await route.fulfill({ response });
  });
  await log.click();
  await expect(dialog.getByRole("alert")).toHaveText("Timed out");
  await log.click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(attempts).toEqual([attempts[0], attempts[0]]);
  const exported = await (await page.request.get("/api/data/export")).json();
  const ids = attempts.map((url) => url.split("/").pop());
  expect(
    exported.practices.filter((entry: { id: string }) =>
      ids.includes(entry.id),
    ),
  ).toHaveLength(1);
});

test("editing one saved solution preserves the other and its own creation date", async ({
  page,
  isMobile,
}) => {
  await editor(page, isMobile);
  const code = page.getByLabel("Solution code", { exact: true });
  const save = async (value: string) => {
    await code.fill(value);
    const response = page.waitForResponse(
      (r) => r.request().method() === "PUT" && r.url().includes("/solutions/"),
    );
    await page
      .getByRole("button", { name: "Save solution", exact: true })
      .click();
    await expect(
      page.getByText("Solution saved.", { exact: true }),
    ).toBeVisible();
    return (await response).json();
  };
  const first = await save("first solution");
  await page.getByRole("button", { name: "Add solution", exact: true }).click();
  const second = await save("second solution");
  expect(second.id).not.toBe(first.id);
  const edited = await save("revised second solution");
  expect(edited).toMatchObject({
    id: second.id,
    createdAt: second.createdAt,
    version: 2,
  });
  const rows = await (
    await page.request.get("/api/problems/1/solutions")
  ).json();
  expect(rows).toEqual(expect.arrayContaining([first, edited]));
});
