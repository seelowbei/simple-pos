import logging
from enum import StrEnum

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.response_headers import API_HEADERS

logger = logging.getLogger(__name__)


class ErrorCode(StrEnum):
    NOT_SIGNED_IN = "NOT_SIGNED_IN"
    OWNER_ONLY = "OWNER_ONLY"
    NO_SHOP = "NO_SHOP"
    DEMO_LOCKED = "DEMO_LOCKED"
    BAD_ORIGIN = "BAD_ORIGIN"
    NOT_FOUND = "NOT_FOUND"
    METHOD_NOT_ALLOWED = "METHOD_NOT_ALLOWED"
    REQUEST_TOO_LARGE = "REQUEST_TOO_LARGE"
    ORDER_NOT_PENDING = "ORDER_NOT_PENDING"
    PAYMENT_LIVE = "PAYMENT_LIVE"
    PAYMENTS_PENDING = "PAYMENTS_PENDING"
    REFUND_CHANGED = "REFUND_CHANGED"
    IDEMPOTENCY_CONFLICT = "IDEMPOTENCY_CONFLICT"
    VALIDATION = "VALIDATION"
    ITEM_UNAVAILABLE = "ITEM_UNAVAILABLE"
    DISCOUNT_TOO_HIGH = "DISCOUNT_TOO_HIGH"
    ORDER_TOO_LARGE = "ORDER_TOO_LARGE"
    PROMO_INVALID = "PROMO_INVALID"
    PROMO_USED_UP = "PROMO_USED_UP"
    CASH_TOO_LOW = "CASH_TOO_LOW"
    PAYNOW_UNAVAILABLE = "PAYNOW_UNAVAILABLE"
    NOTHING_TO_REFUND = "NOTHING_TO_REFUND"
    IMAGE_INVALID = "IMAGE_INVALID"
    LIMIT_REACHED = "LIMIT_REACHED"
    INTERNAL_ERROR = "INTERNAL_ERROR"
    STRIPE_ERROR = "STRIPE_ERROR"
    PAYMENT_UNCERTAIN = "PAYMENT_UNCERTAIN"
    EMAIL_FAILED = "EMAIL_FAILED"
    IMAGE_FAILED = "IMAGE_FAILED"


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

HTTP_ERROR_CODES = {
    400: (ErrorCode.VALIDATION, "The request could not be read."),
    404: (ErrorCode.NOT_FOUND, "Not found."),
    405: (ErrorCode.METHOD_NOT_ALLOWED, "This action is not allowed here."),
}


class AppError(Exception):
    def __init__(self, code: ErrorCode, message: str) -> None:
        super().__init__(message)
        self.status = STATUS_BY_CODE[code]
        self.code = code
        self.message = message


def error_response(status: int, code: str, message: str) -> JSONResponse:
    # Set here too, because a crash and a refused body are answered outside the middleware.
    content = {"error": {"code": code, "message": message}}
    return JSONResponse(content, status_code=status, headers=API_HEADERS)


def body_too_large() -> JSONResponse:
    code = ErrorCode.REQUEST_TOO_LARGE
    return error_response(STATUS_BY_CODE[code], code, "The request is too large.")


async def handle_app_error(request: Request, exc: AppError) -> JSONResponse:
    return error_response(exc.status, exc.code, exc.message)


async def handle_validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    first = exc.errors()[0]
    field = ".".join(str(part) for part in first["loc"][1:])
    message = f"{field}: {first['msg']}" if field else first["msg"]
    return error_response(422, "VALIDATION", message)


async def handle_http_error(request: Request, exc: HTTPException) -> JSONResponse:
    code, message = HTTP_ERROR_CODES.get(exc.status_code, ("HTTP_ERROR", str(exc.detail)))
    response = error_response(exc.status_code, code, message)
    response.headers.update(exc.headers or {})
    return response


async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    logger.error("Unhandled %s on %s", type(exc).__name__, request.method)
    return error_response(500, "INTERNAL_ERROR", "Something went wrong.")


def add_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, handle_app_error)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(HTTPException, handle_http_error)
    app.add_exception_handler(Exception, handle_unexpected_error)
