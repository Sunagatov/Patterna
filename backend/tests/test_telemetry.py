import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from fastapi import FastAPI
from fastapi.testclient import TestClient
from opentelemetry.proto.collector.trace.v1.trace_service_pb2 import (
    ExportTraceServiceRequest,
)
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from prometheus_client import generate_latest

from patterna.telemetry import Telemetry, TelemetryMiddleware


def test_request_outcomes_templates_and_private_data(capsys):
    exporter = InMemorySpanExporter()
    provider = TracerProvider()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    observer = Telemetry(provider=provider)
    app = FastAPI()
    app.state.telemetry = observer
    app.add_middleware(TelemetryMiddleware)

    @app.get("/items/{item_id}")
    def item(item_id: str):
        return {"private": item_id}

    @app.get("/failed")
    def failed():
        raise RuntimeError("PRIVATE_CANARY")

    with TestClient(app, raise_server_exceptions=False) as client:
        assert (
            client.get(
                "/items/PRIVATE_CANARY?secret=PRIVATE_CANARY",
                headers={"Cookie": "PRIVATE_CANARY"},
            ).status_code
            == 200
        )
        assert client.get("/missing-PRIVATE_CANARY").status_code == 404
        assert client.get("/failed").status_code == 500
    metrics = generate_latest(observer.registry).decode()
    logs = capsys.readouterr().out
    spans = exporter.get_finished_spans()
    serialized = json.dumps(
        [
            {"name": s.name, "attributes": dict(s.attributes), "events": list(s.events)}
            for s in spans
        ]
    )
    assert "PRIVATE_CANARY" not in metrics + logs + serialized
    assert 'route="/items/{item_id}"' in metrics
    assert 'route="unmatched"' in metrics
    assert 'status="500"' in metrics
    assert spans[-1].status.is_ok is False
    assert all(not s.events for s in spans)
    assert len([json.loads(line) for line in logs.splitlines()]) == 3
    observer.close()


def test_real_otlp_export_and_private_metrics_listener(monkeypatch):
    captured = []

    class Receiver(BaseHTTPRequestHandler):
        def do_POST(self):
            captured.append(
                (self.path, self.rfile.read(int(self.headers["Content-Length"])))
            )
            self.send_response(200)
            self.end_headers()

        def log_message(self, *_args):
            pass

    collector = ThreadingHTTPServer(("127.0.0.1", 0), Receiver)
    thread = threading.Thread(target=collector.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setenv(
        "OTEL_EXPORTER_OTLP_ENDPOINT", f"http://127.0.0.1:{collector.server_port}"
    )
    monkeypatch.setenv("PATTERNA_METRICS_PORT", "0")
    observer = Telemetry()
    try:
        observer.start()
        with observer.tracer.start_as_current_span("GET /example"):
            pass
        assert observer.provider.force_flush()
        assert captured[0][0] == "/v1/traces"
        payload = ExportTraceServiceRequest.FromString(captured[0][1])
        assert (
            payload.resource_spans[0].resource.attributes[0].value.string_value
            == "patterna-backend"
        )
        assert observer.server[0].server_port > 0
    finally:
        observer.close()
        collector.shutdown()
        collector.server_close()
        thread.join(timeout=3)
