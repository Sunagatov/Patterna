"""Opt-in private metrics and privacy-preserving request traces/logs."""

import json
import os
import time
from contextlib import asynccontextmanager

from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.trace import SpanKind, Status, StatusCode
from prometheus_client import (
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    start_http_server,
)


class Telemetry:
    def __init__(self, registry=None, provider=None):
        self.registry = registry if registry is not None else CollectorRegistry()
        self.provider = provider or TracerProvider(
            resource=Resource({"service.name": "patterna-backend"})
        )
        self.tracer = self.provider.get_tracer("patterna.http")
        labels = ("method", "route", "status")
        self.requests = Counter(
            "patterna_http_requests",
            "Completed HTTP requests",
            labels,
            registry=self.registry,
        )
        self.duration = Histogram(
            "patterna_http_request_duration_seconds",
            "HTTP request duration",
            labels,
            buckets=(0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30),
            registry=self.registry,
        )
        Gauge(
            "patterna_telemetry_started_seconds",
            "Telemetry process start",
            registry=self.registry,
        ).set(time.time())
        self.server = None

    def start(self):
        endpoint = os.environ["OTEL_EXPORTER_OTLP_ENDPOINT"].rstrip("/")
        self.provider.add_span_processor(
            BatchSpanProcessor(
                OTLPSpanExporter(endpoint=endpoint + "/v1/traces", timeout=3)
            )
        )
        self.server = start_http_server(
            int(os.environ.get("PATTERNA_METRICS_PORT", "8001")), registry=self.registry
        )

    def close(self):
        if self.server:
            self.server[0].shutdown()
            self.server[0].server_close()
            self.server[1].join(timeout=3)
        self.provider.shutdown()


@asynccontextmanager
async def lifespan(app):
    observer = (
        Telemetry() if os.environ.get("PATTERNA_TELEMETRY_ENABLED") == "true" else None
    )
    app.state.telemetry = observer
    try:
        if observer:
            observer.start()
        yield
    finally:
        if observer:
            observer.close()
        app.state.telemetry = None


class TelemetryMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        observer = getattr(scope.get("app").state, "telemetry", None)
        if scope["type"] != "http" or observer is None:
            await self.app(scope, receive, send)
            return
        method = (
            scope["method"]
            if scope["method"]
            in {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}
            else "OTHER"
        )
        started = time.monotonic()
        status = 500

        async def response(message):
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        # Never capture headers, raw paths, query strings, exception text or bodies.
        with observer.tracer.start_as_current_span(
            "HTTP",
            kind=SpanKind.SERVER,
            record_exception=False,
            set_status_on_exception=False,
        ) as span:
            try:
                await self.app(scope, receive, response)
            except Exception:
                status = 500
                raise
            finally:
                route = getattr(scope.get("route"), "path", "unmatched")
                duration = time.monotonic() - started
                attrs = {"method": method, "route": route, "status": str(status)}
                observer.requests.labels(**attrs).inc()
                observer.duration.labels(**attrs).observe(duration)
                span.update_name(method + " " + route)
                span.set_attributes(
                    {
                        "http.request.method": method,
                        "http.route": route,
                        "http.response.status_code": status,
                    }
                )
                if status >= 500:
                    span.set_status(Status(StatusCode.ERROR))
                context = span.get_span_context()
                print(
                    json.dumps(
                        {
                            "event": "http_request",
                            "method": method,
                            "status": status,
                            "duration": round(duration, 6),
                            "trace_id": format(context.trace_id, "032x"),
                            "span_id": format(context.span_id, "016x"),
                        }
                    ),
                    flush=True,
                )
