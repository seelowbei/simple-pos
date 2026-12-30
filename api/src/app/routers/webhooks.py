from typing import Annotated

from fastapi import APIRouter, Header, Request

from app.dependencies import Db, StripeClient
from app.domain.errors import ErrorCode
from app.routers.responses import errors
from app.schemas.webhooks import WebhookOut
from app.services import stripe_events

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
    request: Request, signature: StripeSignature, db: Db, stripe: StripeClient
) -> WebhookOut:
    await stripe_events.receive(db, stripe, await request.body(), signature)
    return WebhookOut(received=True)
