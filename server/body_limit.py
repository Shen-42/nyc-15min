"""A limit on how much a request may send.

FastAPI reads and parses a whole body before it runs any route's own checks,
the sign-in and the rate limit among them, so the limit has to come first.
"""

from fastapi.responses import JSONResponse

# Far more than the largest real request, a needs profile of about 200 bytes.
MAX_BODY_BYTES = 16_000


class BodyLimit:
    """Reads the body itself, stops at the limit, and only then passes the
    request on. Counts what arrives, because Content-Length can be left out."""

    def __init__(self, app, max_bytes=MAX_BODY_BYTES):
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        body, more = b"", True
        while more:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body += message.get("body", b"")
            if len(body) > self.max_bytes:
                refused = JSONResponse(status_code=413, content={"detail": "That request is too large."})
                return await refused(scope, receive, send)
            more = message.get("more_body", False)
        passed_on = False

        async def replay():
            nonlocal passed_on
            if passed_on:
                return await receive()
            passed_on = True
            return {"type": "http.request", "body": body, "more_body": False}

        await self.app(scope, replay, send)
