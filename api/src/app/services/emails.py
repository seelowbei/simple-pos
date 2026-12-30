import logging
from dataclasses import asdict, replace

from app.clients.mailjet import Email, Mailjet, MailjetError
from app.config import Settings
from app.domain.email import EmailContent

logger = logging.getLogger(__name__)


async def send(settings: Settings, mailjet: Mailjet, address: str, content: EmailContent) -> None:
    """Send an email under the environment's rules, or raise `MailjetError`."""
    if settings.environment == "local":
        logger.warning("An email was requested. Local sends none.")
        return
    email = Email(to=address, **asdict(content))
    if settings.environment == "staging":
        if address.lower() not in settings.email_allowlist:
            raise MailjetError("the address is not in EMAIL_ALLOWLIST")
        email = replace(email, subject=f"[Staging] {email.subject}")
    await mailjet.send(email)
