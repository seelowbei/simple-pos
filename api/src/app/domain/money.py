def div_round(n: int, d: int) -> int:
    return (2 * n + d) // (2 * d)


def format_cents(cents: int) -> str:
    return f"${cents // 100:,}.{cents % 100:02d}"
