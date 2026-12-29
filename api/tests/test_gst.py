import pytest

from app.domain.gst import included_gst
from app.domain.money import div_round, format_cents


@pytest.mark.parametrize(
    ("n", "d", "expected"),
    [(0, 100, 0), (49, 100, 0), (50, 100, 1), (149, 100, 1), (150, 100, 2), (1, 3, 0), (2, 3, 1)],
)
def test_div_round_rounds_half_up(n: int, d: int, expected: int) -> None:
    assert div_round(n, d) == expected


@pytest.mark.parametrize(
    ("cents", "expected"), [(0, "$0.00"), (5, "$0.05"), (50_000, "$500.00"), (123_456, "$1,234.56")]
)
def test_format_cents(cents: int, expected: str) -> None:
    assert format_cents(cents) == expected


@pytest.mark.parametrize(
    ("total", "rate_bp", "expected"),
    [
        (4000, 900, 330),
        (4000, None, 0),
        (4000, 0, 0),
        (0, 900, 0),
        (6, 900, 0),
        (7, 900, 1),
        (3, 10_000, 2),
    ],
)
def test_included_gst(total: int, rate_bp: int | None, expected: int) -> None:
    assert included_gst(total, rate_bp) == expected
