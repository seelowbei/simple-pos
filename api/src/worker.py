from typing import Any

from workers import Request, Response, asgi

from app.body_limit import BodyTooLarge, check_declared_size, limit_body
from app.errors import body_too_large
from app.main import app


class LimitedRequest(Request):
    @property
    def body(self) -> Any:
        body = super().body
        return limit_body(body) if body else body


class Default(asgi.entrypoint(app)):
    # The adapter loads the whole body into memory before FastAPI runs, so check its size here.
    async def fetch(self, request: Request) -> Any:
        try:
            check_declared_size(request.headers.get("content-length"))
            return await super().fetch(LimitedRequest(request.js_object))
        except BodyTooLarge:
            error = body_too_large()
            return Response(error.body, status=error.status_code, headers=dict(error.headers))
