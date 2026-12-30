from dataclasses import dataclass, field

from app.clients import http
from app.config import Settings

SEND_URL = "https://api.mailjet.com/v3.1/send"


class MailjetError(Exception):
    """An email was not confirmed as sent. The message is logged, so it never holds an address."""


@dataclass(frozen=True)
class Email:
    to: str = field(repr=False)
    sender_address: str | None
    sender_name: str
    subject: str
    text: str = field(repr=False)
    html: str = field(repr=False)


@dataclass(frozen=True)
class Mailjet:
    settings: Settings

    async def send(self, email: Email) -> None:
        key, secret = self.settings.mailjet_api_key, self.settings.mailjet_secret_key
        if not key or not secret:
            raise MailjetError("MAILJET_API_KEY or MAILJET_SECRET_KEY is missing")
        if not email.sender_address:
            raise MailjetError("the sender address is missing")
        message = {
            "From": {"Email": email.sender_address, "Name": email.sender_name},
            "To": [{"Email": email.to}],
            "Subject": email.subject,
            "TextPart": email.text,
            "HTMLPart": email.html,
            # Click tracking would send the private invoice link through Mailjet's redirects.
            "TrackClicks": "disabled",
            "TrackOpens": "disabled",
        }
        try:
            response = await http.send(
                "POST",
                SEND_URL,
                auth=(key.get_secret_value(), secret.get_secret_value()),
                json={"Messages": [message]},
            )
        except http.ConnectionFailed as error:
            raise MailjetError(f"the request did not complete: {error}") from None
        if response.status_code != 200:
            raise MailjetError(f"the request returned {response.status_code}")
        try:
            status = response.json()["Messages"][0]["Status"]
        except IndexError, KeyError, TypeError, ValueError:
            raise MailjetError("the response could not be read") from None
        if status != "success":
            raise MailjetError("the message was refused")
