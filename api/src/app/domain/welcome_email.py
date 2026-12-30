from html import escape

from app.domain.email import EmailContent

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
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8"></head>'
        '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:15px;'
        'line-height:1.5;color:#111111;background:#ffffff">'
        '<div style="max-width:480px;margin:0 auto">'
        '<h1 style="margin:0;font-size:22px">Welcome to Simple POS</h1>'
        f"<p>{escape(INTRO)}</p>"
        f"<p>{escape(STEPS_TITLE)}</p>"
        f"<ul>{steps}</ul>"
        f'<p><a href="{escape(url)}" style="color:#111111">Open Simple POS</a></p>'
        "</div></body></html>"
    )
