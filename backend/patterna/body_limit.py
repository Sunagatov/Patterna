from fastapi import HTTPException
from starlette.responses import JSONResponse

MAX_REQUEST_BYTES = 32 * 1024 * 1024


class BodyLimitMiddleware:
    """Bound streamed JSON too, including requests without Content-Length."""

    def __init__(self, app, maximum=MAX_REQUEST_BYTES):
        self.app, self.maximum = app, maximum

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        received = 0

        async def bounded_receive():
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > self.maximum:
                raise HTTPException(413, "The request exceeds the 32 MiB limit")
            return message

        length = dict(scope.get("headers", [])).get(b"content-length", b"0")
        if length.isdigit() and int(length) > self.maximum:
            return await JSONResponse(
                {"detail": "The request exceeds the 32 MiB limit"}, 413
            )(scope, receive, send)
        await self.app(scope, bounded_receive, send)
