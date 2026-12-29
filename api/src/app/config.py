from typing import Any, Literal, Self

from pydantic import BaseModel, ConfigDict

Environment = Literal["local", "staging", "production"]


class Settings(BaseModel):
    model_config = ConfigDict(hide_input_in_errors=True)

    environment: Environment
    app_origin: str

    @classmethod
    def from_env(cls, env: Any) -> Self:
        return cls.model_validate(
            {name: getattr(env, name.upper(), None) for name in cls.model_fields}
        )
