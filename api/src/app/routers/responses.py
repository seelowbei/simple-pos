from typing import Any

from app.errors import STATUS_BY_CODE, ErrorCode
from app.schemas.common import ErrorOut

SESSION_READ = (ErrorCode.NOT_SIGNED_IN,)
SESSION_WRITE = (ErrorCode.NOT_SIGNED_IN, ErrorCode.BAD_ORIGIN)


def errors(*codes: ErrorCode) -> dict[int | str, dict[str, Any]]:
    by_status: dict[int, list[str]] = {}
    for code in codes:
        by_status.setdefault(STATUS_BY_CODE[code], []).append(f"`{code}`")
    return {
        status: {"model": ErrorOut, "description": ", ".join(names)}
        for status, names in sorted(by_status.items())
    }
