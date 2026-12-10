# Optional request and browser telemetry

Telemetry is disabled by default. It never records solution text, passwords,
headers, cookies, request/response bodies, raw URLs, query strings, user identifiers
or exception messages. Application operations and data behavior are unchanged.

Set `PATTERNA_TELEMETRY_ENABLED=true`, `PATTERNA_METRICS_PORT` (default 8001), and
`OTEL_EXPORTER_OTLP_ENDPOINT` to an existing private OTLP HTTP collector to enable
backend telemetry. The metrics HTTP listener is separate from the application
listener: keep it on a private network and do not publish or reverse-proxy it.
The lifespan closes the listener and exporter during shutdown. Missing exporter
configuration fails startup rather than claiming telemetry is enabled.

Counters and duration histograms use bounded method, route-template and status
labels. Unmatched routes are `unmatched`; raw path parameters are excluded.
The start-time gauge distinguishes present instrumentation from missing evidence.
HTTP spans contain only method, route template and numeric response status;
5xx/uncaught failures mark the span as ERROR. Tail sampling belongs to the collector.
Structured request logs contain method, status, duration and trace/span IDs only.
The collector should accept only this schema and drop other raw application logs.

Build the frontend with `VITE_TELEMETRY_URL` to opt into the existing Faro-compatible
collector. Without it, the application sends nothing. The tiny client reports
startup, JavaScript failures, failed API requests and requests taking at least two
seconds, capped at 60 signals/minute. It sends no cookies or referrer, captures no
console/replay, and ignores collection failures. Expected 401 responses and user
cancellations are not application failures. Nginx access summaries omit addresses
and raw request paths; route-specific diagnostics come from the backend metrics.

Tests cover real OTLP protobuf export, error/404/template metric behavior, private
canaries, failed/slow/cancelled fetches, rate limiting, disabled/unavailable
collection, and actual desktop/phone browser delivery with an isolated receiver.
