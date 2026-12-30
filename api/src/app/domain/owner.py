from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Owner:
    """The signed-in shop."""

    id: str
    is_demo: bool
    shop_name: str
    gst_registered: bool
    max_discount_percent: int
