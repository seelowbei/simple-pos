from fastapi import FastAPI
from fastapi.routing import APIRoute

from app.error_handlers import add_error_handlers
from app.response_headers import ApiHeaders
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
    shops,
    team,
    webhooks,
)

DOCS_URL = "/api/docs"

ROUTERS = (
    health,
    auth,
    shops,
    items,
    promos,
    orders,
    payments,
    refunds,
    settings,
    payment_settings,
    team,
    reports,
    invoices,
    webhooks,
)


def operation_id(route: APIRoute) -> str:
    return route.name


def create_app() -> FastAPI:
    app = FastAPI(
        title="Simple POS API",
        docs_url=DOCS_URL,
        redoc_url=None,
        openapi_url="/api/openapi.json",
        generate_unique_id_function=operation_id,
    )
    app.add_middleware(ApiHeaders, docs_url=DOCS_URL)
    add_error_handlers(app)
    for module in ROUTERS:
        app.include_router(module.router, prefix="/api")
    return app


app = create_app()
