import { test, expect } from "@playwright/test";

test("browser failures reach the collector without private editor or sign-in content", async ({
  page,
}) => {
  const signals: string[] = [];
  await page.route("http://127.0.0.1:19090/collect", async (route) => {
    signals.push(route.request().postData() || "");
    await route.fulfill({
      status: 202,
      headers: { "Access-Control-Allow-Origin": "*" },
      body: "",
    });
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Sign in to Patterna" }),
  ).toBeVisible();
  await page.route("**/api/session", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ detail: "PRIVATE_CANARY" }),
    }),
  );
  await page.getByLabel("Owner password").fill("PRIVATE_CANARY");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.evaluate(() =>
    window.dispatchEvent(
      new ErrorEvent("error", {
        message: "PRIVATE_CANARY",
        filename: "https://private/PRIVATE_CANARY",
      }),
    ),
  );
  await expect
    .poll(() => signals.some((s) => s.includes('"message":"request_error"')))
    .toBe(true);
  await expect
    .poll(() => signals.some((s) => s.includes('"message":"javascript_error"')))
    .toBe(true);
  expect(signals.join("")).not.toContain("PRIVATE_CANARY");
  expect(signals.some((s) => s.includes('"message":"browser_ready"'))).toBe(
    true,
  );
});
