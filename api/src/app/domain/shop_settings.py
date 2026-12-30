from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class ShopSettings:
    shop_name: str
    shop_address: str | None
    gst_registered: bool
    gst_reg_no: str | None
    gst_rate_bp: int
    max_discount_percent: int


def gst_problem(settings: ShopSettings) -> str | None:
    """Say what a GST-registered shop still needs, or None if nothing is missing."""
    if not settings.gst_registered:
        return None
    needed = {"an address": settings.shop_address, "a GST number": settings.gst_reg_no}
    missing = [name for name, value in needed.items() if not value]
    return f"A GST-registered shop needs {' and '.join(missing)}." if missing else None
