import re
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

type Param = str | int | None
type Row = dict[str, Any]

CONSTRAINT_MESSAGE = re.compile(
    r"(CHECK|UNIQUE|NOT NULL|FOREIGN KEY) constraint failed"
    r"(?:: (?!SQLITE_CONSTRAINT)(.*?))?(?:: SQLITE_CONSTRAINT.*)?$"
)


class ConstraintError(Exception):
    """A write broke a constraint, so none of its batch was saved.

    `detail` is what SQLite names: the columns for UNIQUE and NOT NULL, the expression for CHECK,
    and nothing for FOREIGN KEY.
    """

    def __init__(self, kind: str, detail: str) -> None:
        super().__init__(f"{kind} constraint failed: {detail}")
        self.kind = kind
        self.detail = detail


@dataclass(frozen=True)
class Statement:
    sql: str
    params: tuple[Param, ...] = ()


@dataclass(frozen=True)
class Result:
    rows: list[Row]
    changes: int


class Database:
    def __init__(self, binding: Any) -> None:
        self._binding = binding

    async def fetch_all(self, statement: Statement) -> list[Row]:
        result = await self._prepare(statement).run()
        return [dict(row) for row in result["results"]]

    async def fetch_one(self, statement: Statement) -> Row | None:
        rows = await self.fetch_all(statement)
        return rows[0] if rows else None

    async def batch(self, statements: Sequence[Statement]) -> list[Result]:
        prepared = [self._prepare(statement) for statement in statements]
        try:
            results = await self._binding.batch(prepared)
        except Exception as error:
            if match := CONSTRAINT_MESSAGE.search(str(error)):
                raise ConstraintError(match[1], match[2] or "") from error
            raise
        return [
            Result([dict(row) for row in result["results"]], result["meta"]["changes"])
            for result in results
        ]

    def _prepare(self, statement: Statement) -> Any:
        return self._binding.prepare(statement.sql).bind(*statement.params)
