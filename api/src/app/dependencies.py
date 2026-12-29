from typing import Annotated

from fastapi import Depends, Request

from app.config import Settings


async def get_settings(request: Request) -> Settings:
    return Settings.from_env(request.scope.get("env"))


CurrentSettings = Annotated[Settings, Depends(get_settings)]
