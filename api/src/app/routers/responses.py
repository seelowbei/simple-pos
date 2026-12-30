from typing import Any

from app.domain.errors import ErrorCode
from app.errors import STATUS_BY_CODE
from app.schemas.common import ErrorOut

PERSON_READ = (ErrorCode.NOT_SIGNED_IN,)
PERSON_WRITE = (*PERSON_READ, ErrorCode.BAD_ORIGIN)
MEMBER_READ = (*PERSON_READ, ErrorCode.NO_SHOP)
MEMBER_WRITE = (*PERSON_WRITE, ErrorCode.NO_SHOP)
OWNER_READ = (*MEMBER_READ, ErrorCode.OWNER_ONLY)
OWNER_WRITE = (*MEMBER_WRITE, ErrorCode.OWNER_ONLY)


def errors(*codes: ErrorCode) -> dict[int | str, dict[str, Any]]:
    by_status: dict[int, list[str]] = {}
    for code in codes:
        by_status.setdefault(STATUS_BY_CODE[code], []).append(f"`{code}`")
    return {
        status: {"model": ErrorOut, "description": ", ".join(names)}
        for status, names in sorted(by_status.items())
    }
