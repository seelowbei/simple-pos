"""The text of a shop's own PayNow QR. It moves real money."""

import binascii
import re
from dataclasses import dataclass
from typing import Literal

from app.domain.errors import DomainError, ErrorCode

type PayNowType = Literal["mobile", "uen"]

MAX_NAME_LENGTH = 25
PREVIEW_CENTS = 1
PREVIEW_REFERENCE = "PREVIEW"

MOBILE = re.compile(r"(?:\+?65)?([0-9]{8})")
UEN = re.compile(r"[A-Z0-9]{9,13}")
SEPARATORS = re.compile(r"[\s-]")
PROXY_TYPES = {"mobile": "0", "uen": "2"}


@dataclass(frozen=True, slots=True)
class PayNowDetails:
    """Where a shop's own QR sends money. Create one with `read_details`, which checks it."""

    type: PayNowType
    value: str
    name: str


def read_details(paynow_type: PayNowType, value: str, name: str) -> PayNowDetails:
    """Check the details and write the number the way the QR needs it."""
    name = name.strip()
    if not 1 <= len(name) <= MAX_NAME_LENGTH:
        raise _invalid(f"The display name must have 1 to {MAX_NAME_LENGTH} characters.")
    if not (name.isascii() and name.isprintable()):
        raise _invalid("The display name can only have plain English letters, digits and symbols.")
    number = SEPARATORS.sub("", value).upper()
    if paynow_type == "uen":
        if not UEN.fullmatch(number):
            raise _invalid("Enter a UEN of 9 to 13 letters and digits.")
        return PayNowDetails(paynow_type, number, name)
    match = MOBILE.fullmatch(number)
    if match is None:
        raise _invalid("Enter an 8-digit Singapore mobile number.")
    return PayNowDetails(paynow_type, f"+65{match[1]}", name)


def qr_text(details: PayNowDetails, *, amount_cents: int, reference: str) -> str:
    account = (
        _field("00", "SG.PAYNOW")
        + _field("01", PROXY_TYPES[details.type])
        + _field("02", details.value)
        + _field("03", "0")
    )
    text = (
        _field("00", "01")
        + _field("01", "12")
        + _field("26", account)
        + _field("52", "0000")
        + _field("53", "702")
        + _field("54", format_amount(amount_cents))
        + _field("58", "SG")
        + _field("59", details.name)
        + _field("60", "Singapore")
        + _field("62", _field("01", reference))
        + "6304"
    )
    return text + checksum(text)


def preview_text(details: PayNowDetails) -> str:
    """A QR for the settings page. It asks for one cent, because it can be paid like any other."""
    return qr_text(details, amount_cents=PREVIEW_CENTS, reference=PREVIEW_REFERENCE)


def format_amount(cents: int) -> str:
    if cents <= 0:
        raise ValueError("A PayNow QR needs an amount.")
    return f"{cents // 100}.{cents % 100:02d}"


def checksum(text: str) -> str:
    """CRC-16/CCITT-FALSE. The text must already end with the checksum's own `6304`."""
    return f"{binascii.crc_hqx(text.encode(), 0xFFFF):04X}"


def _field(tag: str, value: str) -> str:
    if len(value) > 99:
        raise ValueError(f"QR field {tag} is too long.")
    return f"{tag}{len(value):02d}{value}"


def _invalid(message: str) -> DomainError:
    return DomainError(ErrorCode.VALIDATION, message)
