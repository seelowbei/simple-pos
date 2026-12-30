from html import escape

from app.domain.email import EmailContent, html_link, html_page

INTRO = "You signed in with Google, so we created an account and a new shop for you."
STEPS_TITLE = "Before your first sale:"
STEPS = (
    "Change your shop name in Settings. It starts as your email address and appears on invoices.",
    "Add the items you sell.",
    "Set up PayNow in Settings if you want to accept it.",
)


def write_welcome_email(url: str) -> EmailContent:
    steps = "\n".join(f"- {step}" for step in STEPS)
    return EmailContent(
        sender_name="Simple POS",
        subject="Welcome to Simple POS",
        text=(
            f"Welcome to Simple POS\n\n{INTRO}\n\n{STEPS_TITLE}\n{steps}\n\n"
            f"Open Simple POS:\n{url}\n"
        ),
        html=_html(url),
    )


def _html(url: str) -> str:
    steps = "".join(f"<li>{escape(step)}</li>" for step in STEPS)
    return html_page(
        "Welcome to Simple POS",
        f"<p>{escape(INTRO)}</p><p>{escape(STEPS_TITLE)}</p><ul>{steps}</ul>"
        f"{html_link(url, 'Open Simple POS')}",
    )
