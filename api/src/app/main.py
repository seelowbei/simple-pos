from fastapi import FastAPI
from fastapi.routing import APIRoute

from app.errors import add_error_handlers
from app.routers import health


def operation_id(route: APIRoute) -> str:
    return route.name


def create_app() -> FastAPI:
    app = FastAPI(
        title="Simple POS API",
        docs_url="/api/docs",
        redoc_url=None,
        openapi_url="/api/openapi.json",
        generate_unique_id_function=operation_id,
    )
    add_error_handlers(app)
    app.include_router(health.router, prefix="/api")
    return app


app = create_app()
