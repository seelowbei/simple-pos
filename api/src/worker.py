from typing import Any

from workers import Request, Response, asgi

from app.body_limit import BodyTooLarge, check_declared_size, limit_body
from app.clients.stripe import Stripe
from app.config import Settings
from app.db.database import Database
from app.error_handlers import body_too_large
from app.main import app
from app.services import scheduled_jobs


class LimitedRequest(Request):
    @property
    def body(self) -> Any:
        body = super().body
        return limit_body(body) if body else body


class Default(asgi.entrypoint(app)):  # type: ignore[misc]
    # The adapter loads the whole body into memory before FastAPI runs, so check its size here.
    async def fetch(self, request: Request) -> Any:
        try:
            check_declared_size(request.headers.get("content-length"))
            return await super().fetch(LimitedRequest(request.js_object))
        except BodyTooLarge:
            error = body_too_large()
            return Response(error.body, status=error.status_code, headers=dict(error.headers))

    async def scheduled(self, controller: Any, env: Any, ctx: Any) -> None:
        # `env` arrives without the bindings, so use the ones that `fetch` uses.
        stripe = Stripe(Settings.from_env(self.env))
        await scheduled_jobs.run(controller.cron, Database(self.env.DB), stripe)
