"""An in-memory SQLite database with the parts of the D1 binding that `Database` uses.

It copies what D1 did under `pywrangler dev`: foreign keys on, all-or-nothing batches, at most 100
parameters, D1's error text, and integers bound as REAL because they pass through JavaScript.
"""

import sqlite3
from pathlib import Path
from typing import Any, Self

MIGRATIONS = Path(__file__).parents[1] / "migrations"


class D1Error(Exception):
    pass


def to_d1(value: Any) -> Any:
    return float(value) if isinstance(value, int) else value


def from_d1(value: Any) -> Any:
    return int(value) if isinstance(value, float) and value.is_integer() else value


class FakeStatement:
    def __init__(self, d1: FakeD1, sql: str) -> None:
        self.d1 = d1
        self.sql = sql
        self.params: tuple[Any, ...] = ()

    def bind(self, *params: Any) -> Self:
        self.params = tuple(to_d1(param) for param in params)
        return self

    async def run(self) -> dict[str, Any]:
        return (await self.d1.batch([self]))[0]


class FakeD1:
    def __init__(self) -> None:
        self.connection = sqlite3.connect(":memory:", isolation_level=None, check_same_thread=False)
        self.connection.row_factory = sqlite3.Row
        self.connection.execute("PRAGMA foreign_keys = ON")
        for migration in sorted(MIGRATIONS.glob("*.sql")):
            self.connection.executescript(migration.read_text())
        self.connection.setlimit(sqlite3.SQLITE_LIMIT_VARIABLE_NUMBER, 100)

    def prepare(self, sql: str) -> FakeStatement:
        return FakeStatement(self, sql)

    async def batch(self, statements: list[FakeStatement]) -> list[dict[str, Any]]:
        if not statements:
            raise D1Error("D1_ERROR: No SQL statements detected.")
        self.connection.execute("BEGIN")
        try:
            results = [self._execute(statement) for statement in statements]
            self.connection.execute("COMMIT")
        except sqlite3.IntegrityError as error:
            self.connection.execute("ROLLBACK")
            raise D1Error(
                f"D1_ERROR: {error}: SQLITE_CONSTRAINT (extended: {error.sqlite_errorname})"
            ) from error
        except sqlite3.Error as error:
            self.connection.execute("ROLLBACK")
            raise D1Error(f"D1_ERROR: {error}: SQLITE_ERROR") from error
        return results

    def close(self) -> None:
        self.connection.close()

    def _execute(self, statement: FakeStatement) -> dict[str, Any]:
        before = self.connection.total_changes
        rows = self.connection.execute(statement.sql, statement.params).fetchall()
        return {
            "results": [{key: from_d1(row[key]) for key in row.keys()} for row in rows],
            "meta": {"changes": self.connection.total_changes - before},
        }
