from dataclasses import dataclass
from typing import Literal

from app.domain.owner import Owner

type Role = Literal["owner", "cashier"]


@dataclass(frozen=True, slots=True)
class User:
    """The signed-in person and their current shop. A demo visitor has no `id` or `email`."""

    id: str | None
    email: str | None
    shop: Owner | None
    role: Role | None


@dataclass(frozen=True, slots=True)
class Membership:
    shop_id: str
    shop_name: str
    role: Role
