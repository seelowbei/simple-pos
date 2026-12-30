from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from app.domain.errors import DomainError, ErrorCode
from app.domain.gst import included_gst
from app.domain.money import div_round


@dataclass(frozen=True, slots=True)
class PaidLine:
    order_line_id: str
    qty: int
    net_cents: int
    refunded_qty: int


@dataclass(frozen=True, slots=True)
class RefundRequestLine:
    order_line_id: str
    qty: int


@dataclass(frozen=True, slots=True)
class RefundLine:
    order_line_id: str
    qty: int
    amount_cents: int


@dataclass(frozen=True, slots=True)
class Refund:
    lines: tuple[RefundLine, ...]
    amount_cents: int
    gst_cents: int


def line_refund(net_cents: int, line_qty: int, refunded_qty: int, qty: int) -> int:
    after = div_round(net_cents * (refunded_qty + qty), line_qty)
    before = div_round(net_cents * refunded_qty, line_qty)
    return after - before


def calculate_refund(
    order_lines: Sequence[PaidLine],
    requested: Iterable[RefundRequestLine],
    *,
    refunded_cents: int,
    refunded_gst_cents: int,
    gst_rate_bp: int | None,
) -> Refund:
    """Price a refund. The refunded amounts and GST rate are those saved on the order."""
    if sum(line.net_cents for line in order_lines) == 0:
        raise DomainError(ErrorCode.NOTHING_TO_REFUND, "A $0.00 order cannot be refunded.")

    quantities: dict[str, int] = {}
    for wanted in requested:
        if wanted.qty < 1:
            raise DomainError(ErrorCode.VALIDATION, "Each quantity must be at least 1.")
        quantities[wanted.order_line_id] = quantities.get(wanted.order_line_id, 0) + wanted.qty
    if not quantities:
        raise DomainError(ErrorCode.VALIDATION, "Choose at least one item to refund.")
    if quantities.keys() - {line.order_line_id for line in order_lines}:
        raise DomainError(ErrorCode.VALIDATION, "An item is not part of this order.")

    lines = []
    for line in order_lines:
        qty = quantities.get(line.order_line_id)
        if qty is None:
            continue
        if qty > line.qty - line.refunded_qty:
            raise DomainError(
                ErrorCode.NOTHING_TO_REFUND, "There are not that many left to refund."
            )
        amount = line_refund(line.net_cents, line.qty, line.refunded_qty, qty)
        lines.append(RefundLine(line.order_line_id, qty, amount))

    amount = sum(line.amount_cents for line in lines)
    gst = included_gst(refunded_cents + amount, gst_rate_bp) - refunded_gst_cents
    return Refund(lines=tuple(lines), amount_cents=amount, gst_cents=gst)
