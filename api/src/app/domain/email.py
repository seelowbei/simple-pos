from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class EmailContent:
    sender_name: str
    subject: str
    text: str
    html: str
