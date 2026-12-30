from fastapi import FastAPI
from fastapi.routing import APIRoute

from app import hosting_test
from app.errors import add_error_handlers
from app.routers import (
    auth,
    health,
    invoices,
    items,
    orders,
    payment_settings,
    payments,
    promos,
    refunds,
    reports,
    settings,
    webhooks,
)

ROUTERS = (
    health,
    auth,
    items,
    promos,
    orders,
    payments,
    refunds,
    settings,
    payment_settings,
    reports,
    invoices,
    webhooks,
)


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
    for module in ROUTERS:
        app.include_router(module.router, prefix="/api")
    app.include_router(hosting_test.router, prefix="/api")
    return app


app = create_app()
