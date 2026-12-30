import logging
from dataclasses import asdict, replace

from app.clients import mailpit
from app.clients.mailjet import Email, Mailjet, MailjetError
from app.config import Settings
from app.domain.email import EmailContent

logger = logging.getLogger(__name__)


async def send(
    settings: Settings, mailjet: Mailjet, sender: str | None, address: str, content: EmailContent
) -> None:
    """Send an email under the environment's rules, or raise `MailjetError`."""
    email = Email(to=address, sender_address=sender, **asdict(content))
    if settings.environment == "local":
        await _send_to_mailpit(settings.mailpit_url, email)
        return
    if settings.environment == "staging":
        if address.lower() not in settings.email_allowlist:
            raise MailjetError("the address is not in EMAIL_ALLOWLIST")
        email = replace(email, subject=f"[Staging] {email.subject}")
    await mailjet.send(email)


async def _send_to_mailpit(url: str | None, email: Email) -> None:
    """Put a local email in the Mailpit inbox. Without Mailpit, it is only logged."""
    if not url:
        logger.warning("An email was requested. MAILPIT_URL is not set, so it was not sent.")
        return
    try:
        await mailpit.send(url, email)
    except mailpit.MailpitError as error:
        logger.warning("An email was requested, but Mailpit did not take it: %s", error)
