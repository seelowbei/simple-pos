from typing import Annotated

from fastapi import Depends, Request

from app.config import Settings
from app.db.database import Database


async def get_settings(request: Request) -> Settings:
    return Settings.from_env(request.scope.get("env"))


async def get_db(request: Request) -> Database:
    return Database(request.scope["env"].DB)


CurrentSettings = Annotated[Settings, Depends(get_settings)]
Db = Annotated[Database, Depends(get_db)]
