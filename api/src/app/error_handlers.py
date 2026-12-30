import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.domain.errors import ErrorCode
from app.errors import STATUS_BY_CODE, AppError
from app.response_headers import API_HEADERS

logger = logging.getLogger(__name__)

HTTP_ERROR_CODES = {
    400: (ErrorCode.VALIDATION, "The request could not be read."),
    404: (ErrorCode.NOT_FOUND, "Not found."),
    405: (ErrorCode.METHOD_NOT_ALLOWED, "This action is not allowed here."),
}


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
    return error_response(422, ErrorCode.VALIDATION, message)


async def handle_http_error(request: Request, exc: HTTPException) -> JSONResponse:
    code, message = HTTP_ERROR_CODES.get(exc.status_code, ("HTTP_ERROR", str(exc.detail)))
    response = error_response(exc.status_code, code, message)
    response.headers.update(exc.headers or {})
    return response


async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
    logger.error("Unhandled %s on %s", type(exc).__name__, request.method)
    return error_response(500, ErrorCode.INTERNAL_ERROR, "Something went wrong.")


def add_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(AppError, handle_app_error)
    app.add_exception_handler(RequestValidationError, handle_validation_error)
    app.add_exception_handler(HTTPException, handle_http_error)
    app.add_exception_handler(Exception, handle_unexpected_error)
