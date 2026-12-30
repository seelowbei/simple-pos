from dataclasses import dataclass

from app.domain.pricing import Promo


@dataclass(frozen=True, slots=True)
class PromoCode:
    """A shop's saved code, with the terms it is priced with."""

    id: str
    code: str
    promo: Promo
