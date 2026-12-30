from html import escape

from app.domain.email import EmailContent, html_link, html_page, one_line
from app.domain.times import SINGAPORE, from_utc_text

SUBJECT = "You're invited to a shop on Simple POS"
IGNORE = "If you did not expect this email, you can ignore it."


def write_invitation_email(
    *, shop_name: str, address: str, expires_at: str, url: str
) -> EmailContent:
    expires = from_utc_text(expires_at).astimezone(SINGAPORE)
    lines = [
        f"{one_line(shop_name)} invited you to join as a cashier.",
        f"To join, sign in with Google as {address}. Another address will not work.",
        f"This invitation expires on {expires.day} {expires:%b %Y}.",
    ]
    text = "\n\n".join([SUBJECT, *lines, f"Open Simple POS:\n{url}", IGNORE])
    paragraphs = "".join(f"<p>{escape(line)}</p>" for line in lines)
    return EmailContent(
        sender_name="Simple POS",
        subject=SUBJECT,
        text=f"{text}\n",
        html=html_page(
            SUBJECT, f"{paragraphs}{html_link(url, 'Open Simple POS')}<p>{escape(IGNORE)}</p>"
        ),
    )
