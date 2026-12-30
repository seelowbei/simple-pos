from typing import Annotated

from fastapi import APIRouter, Header, Request

from app import hosting_test
from app.dependencies import CurrentSettings
from app.errors import ErrorCode, NotBuiltYet
from app.routers.responses import errors
from app.schemas.webhooks import WebhookOut

router = APIRouter(tags=["webhooks"])


StripeSignature = Annotated[str, Header(alias="Stripe-Signature")]
EVENT_BODY = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": {"type": "object"}}},
    }
}


@router.post("/webhooks/stripe", openapi_extra=EVENT_BODY, responses=errors(ErrorCode.VALIDATION))
async def receive_stripe_event(
    request: Request, signature: StripeSignature, settings: CurrentSettings
) -> WebhookOut:
    if hosting_test.is_on(settings):
        await hosting_test.receive_webhook(request, settings, signature)
        return WebhookOut(received=True)
    raise NotBuiltYet
