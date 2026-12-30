from typing import Any

from workers import asgi

from app import hosting_test
from app.main import app


class Default(asgi.entrypoint(app)):
    async def scheduled(self, controller: Any, env: Any, ctx: Any) -> None:
        await hosting_test.run_cron(self.env)
