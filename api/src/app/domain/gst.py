from app.domain.money import div_round


def included_gst(total_cents: int, rate_bp: int | None) -> int:
    """GST contained in a GST-inclusive total. A rate of None means the shop is not registered."""
    if rate_bp is None:
        return 0
    return div_round(total_cents * rate_bp, 10_000 + rate_bp)
