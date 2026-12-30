from dataclasses import dataclass
from html import escape


@dataclass(frozen=True, slots=True)
class EmailContent:
    sender_name: str
    subject: str
    text: str
    html: str


def one_line(text: str) -> str:
    return " ".join(text.split())


def html_page(title: str, body: str) -> str:
    """Wrap `body`, which must already be escaped, in the layout of the emails from Simple POS."""
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8"></head>'
        '<body style="margin:0;padding:24px;font-family:Arial,sans-serif;font-size:15px;'
        'line-height:1.5;color:#111111;background:#ffffff">'
        '<div style="max-width:480px;margin:0 auto">'
        f'<h1 style="margin:0;font-size:22px">{escape(title)}</h1>'
        f"{body}"
        "</div></body></html>"
    )


def html_link(url: str, label: str) -> str:
    return f'<p><a href="{escape(url)}" style="color:#111111">{escape(label)}</a></p>'
