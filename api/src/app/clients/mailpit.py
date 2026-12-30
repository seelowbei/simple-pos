from app.clients import http
from app.clients.mailjet import Email

SENDER_ADDRESS = "local@example.test"


class MailpitError(Exception):
    """An email did not reach the local inbox."""


async def send(url: str, email: Email) -> None:
    message = {
        "From": {"Email": SENDER_ADDRESS, "Name": email.sender_name},
        "To": [{"Email": email.to}],
        "Subject": email.subject,
        "Text": email.text,
        "HTML": email.html,
    }
    try:
        response = await http.send("POST", f"{url}/api/v1/send", json=message)
    except http.ConnectionFailed as error:
        raise MailpitError(f"the request did not complete: {error}") from None
    if response.status_code != 200:
        raise MailpitError(f"the request returned {response.status_code}")
