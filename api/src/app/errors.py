from app.domain.errors import ErrorCode

CODES_BY_STATUS = {
    401: (ErrorCode.NOT_SIGNED_IN,),
    403: (
        ErrorCode.OWNER_ONLY,
        ErrorCode.NO_SHOP,
        ErrorCode.DEMO_LOCKED,
        ErrorCode.BAD_ORIGIN,
    ),
    404: (ErrorCode.NOT_FOUND,),
    405: (ErrorCode.METHOD_NOT_ALLOWED,),
    409: (
        ErrorCode.ORDER_NOT_PENDING,
        ErrorCode.PAYMENT_LIVE,
        ErrorCode.PAYMENTS_PENDING,
        ErrorCode.REFUND_CHANGED,
        ErrorCode.IDEMPOTENCY_CONFLICT,
    ),
    413: (ErrorCode.REQUEST_TOO_LARGE,),
    422: (
        ErrorCode.VALIDATION,
        ErrorCode.ITEM_UNAVAILABLE,
        ErrorCode.DISCOUNT_TOO_HIGH,
        ErrorCode.ORDER_TOO_LARGE,
        ErrorCode.PROMO_INVALID,
        ErrorCode.PROMO_USED_UP,
        ErrorCode.CASH_TOO_LOW,
        ErrorCode.PAYNOW_UNAVAILABLE,
        ErrorCode.NOTHING_TO_REFUND,
        ErrorCode.IMAGE_INVALID,
    ),
    429: (ErrorCode.LIMIT_REACHED,),
    500: (ErrorCode.INTERNAL_ERROR,),
    502: (ErrorCode.STRIPE_ERROR, ErrorCode.PAYMENT_UNCERTAIN, ErrorCode.EMAIL_FAILED),
    503: (ErrorCode.IMAGE_FAILED,),
}
STATUS_BY_CODE = {code: status for status, codes in CODES_BY_STATUS.items() for code in codes}


class AppError(Exception):
    def __init__(self, code: ErrorCode, message: str) -> None:
        super().__init__(message)
        self.status = STATUS_BY_CODE[code]
        self.code = code
        self.message = message
