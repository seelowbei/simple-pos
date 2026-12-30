from fastapi import FastAPI
from fastapi.routing import APIRoute

from app.docs_page import DOCS_URL, OPENAPI_URL, show_docs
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
        docs_url=None,
        redoc_url=None,
        openapi_url=OPENAPI_URL,
        generate_unique_id_function=operation_id,
    )
    app.add_middleware(ApiHeaders)
    app.add_route(DOCS_URL, show_docs, include_in_schema=False)
    add_error_handlers(app)
    for module in ROUTERS:
        app.include_router(module.router, prefix="/api")
    return app


app = create_app()
