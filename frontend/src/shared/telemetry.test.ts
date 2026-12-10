import { describe, it, expect, vi } from "vitest";
import { createTelemetry, observeFetch } from "./telemetry";

describe("private telemetry", () => {
  it("sends fixed signals without identity, URLs or response data and caps volume", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
    let now = 1000;
    const report = createTelemetry(
      "https://collector.example/collect",
      send,
      () => now,
    );
    const monitored = observeFetch(
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response("PRIVATE_CANARY", { status: 503 })),
      report,
      () => 50,
    );
    await monitored("/api/PRIVATE_CANARY?secret=PRIVATE_CANARY", {
      body: "PRIVATE_CANARY",
      headers: { Cookie: "PRIVATE_CANARY" },
    });
    expect(send).toHaveBeenCalledTimes(1);
    const options = send.mock.calls[0][1]!;
    expect(options.credentials).toBe("omit");
    expect(options.referrerPolicy).toBe("no-referrer");
    expect(JSON.stringify(options)).not.toContain("PRIVATE_CANARY");
    expect(JSON.parse(String(options.body)).logs[0].message).toBe(
      "request_error",
    );
    for (let i = 0; i < 100; i++) report("javascript_error");
    expect(send).toHaveBeenCalledTimes(60);
    now += 60_000;
    report("browser_ready");
    expect(send).toHaveBeenCalledTimes(61);
  });

  it("preserves fetch behavior, reports network/slow failures and ignores expected 401/cancellation", async () => {
    const report = vi.fn();
    const response = new Response(null, { status: 401 });
    expect(
      await observeFetch(
        vi.fn<typeof fetch>().mockResolvedValue(response),
        report,
      )("/api/workspace"),
    ).toBe(response);
    expect(report).not.toHaveBeenCalled();
    const failure = new TypeError("PRIVATE_CANARY");
    await expect(
      observeFetch(
        vi.fn<typeof fetch>().mockRejectedValue(failure),
        report,
      )("/private"),
    ).rejects.toBe(failure);
    expect(report.mock.calls[0][0]).toBe("request_error");
    report.mockClear();
    await expect(
      observeFetch(
        vi
          .fn<typeof fetch>()
          .mockRejectedValue(new DOMException("private", "AbortError")),
        report,
      )("/private"),
    ).rejects.toThrow();
    expect(report).not.toHaveBeenCalled();
    let ticks = 0;
    await observeFetch(
      vi.fn<typeof fetch>().mockResolvedValue(new Response()),
      report,
      () => ticks++ * 2500,
    )("/api/workspace");
    expect(report).toHaveBeenCalledWith("request_slow", 200, 2500);
  });

  it("disabled or unavailable collection never breaks the application", () => {
    const send = vi.fn<typeof fetch>().mockRejectedValue(new Error("private"));
    createTelemetry("", send)("browser_ready");
    expect(send).not.toHaveBeenCalled();
    expect(() =>
      createTelemetry("/collect", () => {
        throw new Error("private");
      })("browser_ready"),
    ).not.toThrow();
  });
});
