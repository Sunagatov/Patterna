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
  const title = await restoreSolution(page);
  release();
  await reopenRestored(page, isMobile, title);
});

test("a committed restore invalidates cached solutions even if refreshing progress fails", async ({
  page,
  isMobile,
}) => {
  await editor(page, isMobile);
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Patterna home" })
    .click();
  await page.route("**/api/workspace*", (route) => route.abort("failed"), {
    times: 1,
  });
  const title = await restoreSolution(page);
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "Restore completed",
  );
  await reopenRestored(page, isMobile, title);
});

async function restoreSolution(page: Page) {
  const backup = await (await page.request.get("/api/data/export")).json();
  const title = `Restored during loading ${test.info().project.name} ${crypto.randomUUID().slice(0, 8)}`;
  backup.solutions.push({ ...sampleSolution(title), version: 1 });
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
  return title;
}

async function reopenRestored(page: Page, isMobile: boolean, title: string) {
  await page.getByRole("button", { name: "Close your data" }).click();
  await page
    .getByRole("link", { name: "Concatenation of Array", exact: true })
    .click();
  if (isMobile) await page.getByRole("button", { name: /^Solutions/ }).click();
  await expect(
    page.getByRole("button", { name: title, exact: true }),
  ).toBeVisible();
}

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
  const title = `Practice ${crypto.randomUUID()}`;
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill(title);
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

  await page.reload();
  if (isMobile) await page.getByRole("button", { name: /^Solutions/ }).click();
  await page.getByRole("button", { name: title, exact: true }).click();
  await expect(code).toHaveValue(edited.code);
  page.once("dialog", (dialog) =>
    dialog.message().includes(title) ? dialog.accept() : dialog.dismiss(),
  );
  await page.getByRole("button", { name: "Delete selected solution" }).click();
  await expect(
    page.getByText("Solution deleted.", { exact: true }),
  ).toBeVisible();
  const remaining = await (
    await page.request.get("/api/problems/1/solutions")
  ).json();
  expect(remaining).toEqual(
    rows.filter((row: { id: string }) => row.id !== edited.id),
  );
  await page
    .getByRole("banner")
    .getByRole("link", { name: "Patterna home" })
    .click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByLabel("Owner password")).toBeVisible();
  expect((await page.request.get("/api/workspace")).status()).toBe(401);
});

test("a stale recovery dialog cannot replace or discard newer edits in the first tab", async ({
  page,
  context,
  isMobile,
}) => {
  await editor(page, isMobile);
  const code = page.getByLabel("Solution code", { exact: true });
  await code.fill("first edit");
  const second = await context.newPage();
  for (const action of ["Restore draft", "Discard draft"]) {
    await second.goto("/problems/concatenation-of-array");
    const button = second.getByRole("button", { name: action, exact: true });
    await expect(button).toBeVisible();
    const newer = "edited while waiting for " + action;
    await code.fill(newer);
    await button.click();
    await expect(second.getByText(/device draft changed/)).toBeVisible();
    await expect(code).toHaveValue(newer);
    expect(
      await page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("patterna.solution-draft.v1.1")!)
            .draft.code,
      ),
    ).toBe(newer);
  }
  await second.close();
});

function sampleSolution(title: string) {
  return {
    id: crypto.randomUUID(),
    problemId: 1,

    title,
    language: "",
    approach: "",
    timeComplexity: "",
    spaceComplexity: "",
    code: "return 1",
    thoughts: "",
    createdAt: "2026-12-01T12:00:00Z",
    updatedAt: "2026-12-01T12:00:00Z",
  };
}

test("a problem opened during browser import loads the imported solution", async ({
  page,
  isMobile,
}) => {
  const title = `Imported ${crypto.randomUUID()}`;
  await page.evaluate(
    (entry) =>
      localStorage.setItem("patterna.solutions.v1", JSON.stringify([entry])),
    sampleSolution(title),
  );
  await page.reload();
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/browser-import*", async (route) => {
    await hold;
    await route.continue();
  });
  await page
    .getByRole("button", { name: "Import previous browser data" })
    .click();
  try {
    await page
      .getByRole("link", { name: "Concatenation of Array", exact: true })
      .click();
    await expect(page.getByText("Importing browser data…")).toBeVisible();
  } finally {
    release();
  }
  if (isMobile) await page.getByRole("button", { name: /^Solutions/ }).click();
  await expect(
    page.getByRole("button", { name: title, exact: true }),
  ).toBeVisible();
});

test("an empty workspace response offers retry instead of hanging", async ({
  page,
}) => {
  const workspace = "**/api/workspace*";
  await page.route(workspace, (route) => route.fulfill({ status: 204 }));
  await page.reload();
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();
  await page.unroute(workspace);
  await retry.click();
  await expect(
    page.getByRole("heading", { name: "Problem library", exact: true }),
  ).toBeVisible();
});

test("a missing progress receipt reports an error and allows retry", async ({
  page,
}) => {
  await page.goto("/problems/concatenation-of-array");
  const review = page.getByRole("button", {
    name: "Needs review",
    exact: true,
  });
  await expect(review).toBeVisible();
  const original = await review.getAttribute("aria-pressed");
  await page.route(
    "**/api/problems/1/progress",
    (route) => route.fulfill({ status: 204 }),
    { times: 1 },
  );
  await review.click();
  await expect(page.getByRole("alert")).toContainText("Try again");
  await expect(review).toHaveAttribute("aria-pressed", String(original));
  await review.click();
  await expect(review).toHaveAttribute(
    "aria-pressed",
    String(original !== "true"),
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
  await review.click();
  await expect(review).toHaveAttribute("aria-pressed", String(original));
});

test("lost solution responses reconcile committed writes and retain newer edits", async ({
  page,
  isMobile,
}) => {
  await editor(page, isMobile);
  const code = page.getByLabel("Solution code", { exact: true });
  const save = page.getByRole("button", { name: "Save solution", exact: true });
  const list = "/api/problems/1/solutions";
  const before = await (await page.request.get(list)).json();
  const initial = `first ${crypto.randomUUID()}`;
  const committed = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let id = "";
  await page.route("**/api/problems/1/solutions/*", async (route) => {
    if (route.request().method() === "PUT" && !id) {
      const response = await route.fetch();
      id = (await response.json()).id;
      committed.resolve();
      await release.promise;
      await route.abort("failed");
    } else if (route.request().method() === "DELETE") {
      const response = await route.fetch();
      expect(response.status()).toBe(204);
      await route.abort("failed");
    } else await route.continue();
  });
  await code.fill(initial);
  await save.click();
  await committed.promise;
  await code.fill("later edit");
  release.resolve();
  await expect(
    page.getByText("Earlier edits saved. New edits are unsaved."),
  ).toBeVisible();
  await expect(code).toHaveValue("later edit");
  await save.click();
  await expect(
    page.getByText("Solution saved.", { exact: true }),
  ).toBeVisible();
  const after = await (await page.request.get(list)).json();
  expect(after).toHaveLength(before.length + 1);
  expect(after).toContainEqual(
    expect.objectContaining({ id, version: 2, code: "later edit" }),
  );
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete selected solution" }).click();
  await expect(
    page.getByText("Solution deleted.", { exact: true }),
  ).toBeVisible();
  expect(await (await page.request.get(list)).json()).toEqual(before);
});

test("a mismatched save receipt keeps the draft and retries with its original identity", async ({
  page,
  isMobile,
}) => {
  await editor(page, isMobile);
  const code = page.getByLabel("Solution code", { exact: true });
  const save = page.getByRole("button", { name: "Save solution", exact: true });
  await code.fill("keep this draft");
  let requested = "";
  await page.route(
    "**/api/problems/1/solutions/*",
    async (route) => {
      requested = route.request().url();
      await route.fulfill({
        json: {
          ...sampleSolution("Wrong record"),
          code: "keep this draft",
          version: 1,
        },
      });
    },
    { times: 1 },
  );
  await save.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(code).toHaveValue("keep this draft");
  expect(
    await page.evaluate(() =>
      localStorage.getItem("patterna.solution-draft.v1.1"),
    ),
  ).toContain("keep this draft");
  const retry = page.waitForRequest((req) => req.method() === "PUT");
  await save.click();
  expect((await retry).url()).toBe(requested);
  await expect(
    page.getByText("Solution saved.", { exact: true }),
  ).toBeVisible();
});

test("empty question and history responses cannot masquerade as missing records", async ({
  page,
}) => {
  const question = "**/api/problems/1/question";
  await page.route(question, (route) => route.fulfill({ status: 204 }));
  await page.goto("/problems/concatenation-of-array");
  const retry = page.getByRole("button", { name: "Retry", exact: true });
  await expect(retry).toBeVisible();
  await page.unroute(question);
  await retry.click();
  await expect(page.getByText("Loading question…")).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  const history = "**/api/problems/1/status-history";
  await page.route(history, (route) => route.fulfill({ status: 204 }));
  await page.getByRole("button", { name: /^Practice history/ }).click();
  const retryHistory = page.getByRole("button", {
    name: "Retry status history",
  });
  await expect(retryHistory).toBeVisible();
  await page.unroute(history);
  await retryHistory.click();
  await expect(retryHistory).toHaveCount(0);
});

test("Tab indents code, Escape then Tab moves forward without editing", async ({
  page,
  isMobile,
}) => {
  await editor(page, isMobile);
  const code = page.getByLabel("Solution code", { exact: true });
  await code.fill("return 1");
  await code.press("Home");
  await code.press("Tab");
  await expect(code).toHaveValue("  return 1");
  await code.press("Escape");
  await code.press("Tab");
  await expect(code).not.toBeFocused();
  await expect(code).toHaveValue("  return 1");
  await page.keyboard.press("Shift+Tab");
  await expect(code).toBeFocused();
});

test("a failed delete keeps the saved solution and never replays the request", async ({
  page,
  isMobile,
}) => {
  await editor(page, isMobile);
  const code = page.getByLabel("Solution code", { exact: true });
  const content = `preserve ${crypto.randomUUID()}`;
  await code.fill(content);
  await page
    .getByRole("button", { name: "Save solution", exact: true })
    .click();
  await expect(
    page.getByText("Solution saved.", { exact: true }),
  ).toBeVisible();
  let attempts = 0;
  await page.route("**/api/problems/1/solutions/*", (route) => {
    attempts++;
    return route.abort("failed");
  });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete selected solution" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(code).toHaveValue(content);
  expect(attempts).toBe(1);
  const rows = await (
    await page.request.get("/api/problems/1/solutions")
  ).json();
  expect(rows).toContainEqual(expect.objectContaining({ code: content }));
});

test("reverting during an outstanding save keeps the latest device draft", async ({
  page,
  isMobile,
}) => {
  await editor(page, isMobile);
  const code = page.getByLabel("Solution code", { exact: true });
  const save = page.getByRole("button", { name: "Save solution", exact: true });
  await code.fill("original");
  await save.click();
  await expect(
    page.getByText("Solution saved.", { exact: true }),
  ).toBeVisible();
  const committed = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(
    "**/api/problems/1/solutions/*",
    async (route) => {
      const response = await route.fetch();
      committed.resolve();
      await release.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await code.fill("replacement");
  await save.click();
  await committed.promise;
  try {
    await code.fill("original");
    await expect(
      page.getByText("Unsaved changes", { exact: true }),
    ).toBeVisible();
    const saved = await page.evaluate(() =>
      JSON.parse(
        localStorage.getItem("patterna.solution-draft.v1.1") ?? "null",
      ),
    );
    expect(saved?.draft.code).toBe("original");
  } finally {
    release.resolve();
  }
  await expect(
    page.getByText("Earlier edits saved. New edits are unsaved."),
  ).toBeVisible();
  await save.click();
  await expect(
    page.getByText("Solution saved.", { exact: true }),
  ).toBeVisible();
});
