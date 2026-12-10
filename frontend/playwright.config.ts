import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  timeout: 30_000,
  reporter: "line",
  use: { baseURL: "http://127.0.0.1:5173", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } },
    {
      name: "phone",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: [
    {
      command:
        "cd ../backend && uv run uvicorn patterna.main:app --host 127.0.0.1 --port 18091",
      url: "http://127.0.0.1:18091/api/health",
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "npm run dev",
      url: "http://127.0.0.1:5173",
      reuseExistingServer: !process.env.CI,
      env: {
        PATTERNA_API_TARGET: "http://127.0.0.1:18091",
        VITE_TELEMETRY_URL: "http://127.0.0.1:19090/collect",
      },
    },
  ],
});
