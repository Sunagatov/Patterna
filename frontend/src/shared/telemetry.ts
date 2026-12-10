type Signal =
  "browser_ready" | "javascript_error" | "request_error" | "request_slow";

// No messages, URLs, page contents, headers, bodies, identity or session IDs.
export function createTelemetry(
  endpoint: string,
  send: typeof fetch = fetch,
  now = Date.now,
) {
  let windowStart = now();
  let count = 0;
  return (event: Signal, status = 0, duration = 0) => {
    if (!endpoint) return;
    if (now() - windowStart >= 60_000) {
      windowStart = now();
      count = 0;
    }
    if (count >= 60) return;
    count++;
    const body = JSON.stringify({
      meta: {
        app: { name: "patterna-frontend" },
        sdk: { name: "patterna", version: "1" },
      },
      logs: [
        {
          timestamp: new Date(now()).toISOString(),
          level: event.endsWith("error") ? "error" : "info",
          message: event,
          context: {
            status: String(Math.max(0, Math.min(599, Math.trunc(status) || 0))),
            duration_ms: String(
              Math.max(0, Math.min(120000, Math.round(duration) || 0)),
            ),
          },
        },
      ],
    });
    try {
      void send(endpoint, {
        method: "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    } catch {
      /* Monitoring must not interrupt editing. */
    }
  };
}

export const signal = createTelemetry(import.meta.env.VITE_TELEMETRY_URL || "");

export function startTelemetry() {
  if (!import.meta.env.VITE_TELEMETRY_URL) return;
  window.addEventListener("error", () => signal("javascript_error"));
  window.addEventListener("unhandledrejection", () =>
    signal("javascript_error"),
  );
  signal("browser_ready");
}

export function observeFetch(
  send: typeof fetch,
  report = signal,
  now = performance.now.bind(performance),
): typeof fetch {
  return async (input, init) => {
    const start = now();
    try {
      const response = await send(input, init);
      const duration = now() - start;
      if (response.status >= 500)
        report("request_error", response.status, duration);
      else if (duration >= 2000)
        report("request_slow", response.status, duration);
      return response;
    } catch (error) {
      // User cancellation is not an outage.
      if (!(error instanceof DOMException && error.name === "AbortError"))
        report("request_error", 0, now() - start);
      throw error;
    }
  };
}
