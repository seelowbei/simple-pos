from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

API_HEADERS = {
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    "Referrer-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex",
}
DOCS_POLICY = (
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self'; "
    "script-src https://cdn.jsdelivr.net/npm/ 'unsafe-inline'; "
    "style-src https://cdn.jsdelivr.net/npm/ 'unsafe-inline'; "
    "img-src https://fastapi.tiangolo.com data:"
)


class ApiHeaders:
    """Add the security headers that a response does not set itself."""

    def __init__(self, app: ASGIApp, docs_url: str) -> None:
        self.app = app
        self.docs_headers = API_HEADERS | {"Content-Security-Policy": DOCS_POLICY}
        self.docs_url = docs_url

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        added = self.docs_headers if scope["path"] == self.docs_url else API_HEADERS

        async def send_with_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for name, value in added.items():
                    headers.setdefault(name, value)
            await send(message)

        await self.app(scope, receive, send_with_headers)
