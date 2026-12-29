from pydantic import BaseModel

from app.config import Environment


class HealthOut(BaseModel):
    status: str
    environment: Environment
