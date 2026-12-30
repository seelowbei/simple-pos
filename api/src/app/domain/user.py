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
class Account:
    """A person who signed in with Google, so never a demo visitor."""

    id: str
    email: str


@dataclass(frozen=True, slots=True)
class Member:
    """The owner or a cashier of the current shop. A demo visitor has no `user_id`."""

    user_id: str | None
    role: Role
    shop: Owner


@dataclass(frozen=True, slots=True)
class Membership:
    shop_id: str
    shop_name: str
    role: Role
