import inspect
from collections import Counter
from collections.abc import Callable, Iterator

from export_openapi import OPENAPI_PATH, render
from fastapi import APIRouter, Depends, FastAPI
from fastapi.dependencies.models import Dependant
from fastapi.routing import iter_route_contexts

from app.main import create_app


def operations(app: FastAPI) -> Iterator[dict]:
    for path in app.openapi()["paths"].values():
        yield from path.values()


def api_dependants(app: FastAPI) -> Iterator[Dependant]:
    for route in iter_route_contexts(app.routes):
        if dependant := getattr(route, "dependant", None):
            yield dependant


def calls(dependant: Dependant) -> Iterator[Callable]:
    if dependant.call:
        yield dependant.call
    for child in dependant.dependencies:
        yield from calls(child)


def is_async(call: Callable) -> bool:
    """FastAPI's security classes are called through their instance's `__call__`."""
    function = call if inspect.isroutine(call) else call.__call__
    return inspect.iscoroutinefunction(function) or inspect.isasyncgenfunction(function)


def plain_def_calls(app: FastAPI) -> list[str]:
    return [
        call.__name__
        for dependant in api_dependants(app)
        for call in calls(dependant)
        if not is_async(call)
    ]


def test_the_checks_see_every_operation() -> None:
    app = create_app()

    assert len(list(api_dependants(app))) == len(list(operations(app))) > 0


def test_routes_and_dependencies_are_async() -> None:
    assert plain_def_calls(create_app()) == []


def test_plain_def_routes_and_dependencies_are_detected() -> None:
    app = FastAPI()

    def plain_dependency() -> None: ...

    @app.get("/route")
    def plain_route() -> None: ...

    router = APIRouter()

    @router.get("/dependency", dependencies=[Depends(plain_dependency)])
    async def async_route() -> None: ...

    app.include_router(router)

    assert plain_def_calls(app) == ["plain_route", "plain_dependency"]


def test_exception_handlers_are_async() -> None:
    handlers = create_app().exception_handlers.values()

    assert [h.__name__ for h in handlers if not inspect.iscoroutinefunction(h)] == []


def test_operation_ids_are_unique() -> None:
    ids = Counter(operation["operationId"] for operation in operations(create_app()))

    assert [name for name, count in ids.items() if count > 1] == []


def test_committed_openapi_matches_the_app() -> None:
    assert OPENAPI_PATH.read_text() == render(), "Run: uv run python scripts/export_openapi.py"
