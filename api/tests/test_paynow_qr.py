import pytest

from app.domain.errors import DomainError
from app.domain.paynow_qr import (
    PayNowDetails,
    PayNowType,
    checksum,
    format_amount,
    preview_text,
    qr_text,
    read_details,
)

UEN = PayNowDetails("uen", "00000000X", "TEST SHOP")
MOBILE = PayNowDetails("mobile", "+6500000000", "TEST SHOP")

EMV_SAMPLE = (
    "00020101021229300012D156000000000510A93FO3230Q31280012D15600000001030812345678520441115802CN"
    "5914BEST TRANSPORT6007BEIJING64200002ZH0104最佳运输0202北京540523.7253031565502016233030412340"
    "603***0708A60086670902ME91320016A0112233449988770708123456786304"
)


def read_fields(text: str) -> dict[str, str]:
    fields = {}
    while text:
        tag, length = text[:2], int(text[2:4])
        assert tag not in fields and len(text) >= 4 + length
        fields[tag], text = text[4 : 4 + length], text[4 + length :]
    return fields


@pytest.mark.parametrize(
    ("text", "crc"),
    [
        ("123456789", "29B1"),
        ("", "FFFF"),
        ("A", "B915"),
        (EMV_SAMPLE, "A13A"),
    ],
    ids=["check value", "empty", "one letter", "EMVCo sample"],
)
def test_the_checksum_matches_published_values(text: str, crc: str) -> None:
    assert checksum(text) == crc


def test_the_checksum_keeps_its_leading_zeros() -> None:
    crcs = [checksum(str(number)) for number in range(200)]

    assert all(len(crc) == 4 for crc in crcs)
    assert any(crc.startswith("0") for crc in crcs)


def test_the_whole_text_for_a_uen() -> None:
    text = qr_text(UEN, amount_cents=4000, reference="ORD-000123")

    body = (
        "000201010212"
        "26360009SG.PAYNOW01012020900000000X03010"
        "520400005303702540540.005802SG5909TEST SHOP6009Singapore"
        "62140110ORD-0001236304"
    )
    assert text == body + checksum(body)


@pytest.mark.parametrize(
    ("details", "proxy"), [(UEN, ("2", "00000000X")), (MOBILE, ("0", "+6500000000"))]
)
def test_every_field_can_be_read_back(details: PayNowDetails, proxy: tuple[str, str]) -> None:
    fields = read_fields(qr_text(details, amount_cents=4000, reference="ORD-000123"))

    account, extra = read_fields(fields.pop("26")), read_fields(fields.pop("62"))
    assert account == {"00": "SG.PAYNOW", "01": proxy[0], "02": proxy[1], "03": "0"}
    assert extra == {"01": "ORD-000123"}
    assert len(fields.pop("63")) == 4
    assert fields == {
        "00": "01",
        "01": "12",
        "52": "0000",
        "53": "702",
        "54": "40.00",
        "58": "SG",
        "59": "TEST SHOP",
        "60": "Singapore",
    }


@pytest.mark.parametrize(
    ("cents", "text"),
    [(1, "0.01"), (10, "0.10"), (99, "0.99"), (100, "1.00"), (4005, "40.05"), (50_000, "500.00")]
    + [(123_456, "1234.56")],
)
def test_amounts_have_two_decimals_and_no_commas(cents: int, text: str) -> None:
    assert format_amount(cents) == text


@pytest.mark.parametrize("cents", [0, -1])
def test_a_qr_needs_an_amount(cents: int) -> None:
    with pytest.raises(ValueError, match="amount"):
        qr_text(UEN, amount_cents=cents, reference="ORD-000001")


def test_the_preview_asks_for_one_cent() -> None:
    fields = read_fields(preview_text(UEN))

    assert fields["54"] == "0.01"
    assert read_fields(fields["62"]) == {"01": "PREVIEW"}


@pytest.mark.parametrize(
    "name", ["A", "A" * 25, "Tan & Sons (Bedok) #01-02", 'Joe\'s 100% "Kopi"', "6304 5802SG"]
)
def test_names_with_symbols_are_kept_exactly(name: str) -> None:
    details = read_details("uen", "00000000X", f" {name} ")

    assert read_fields(qr_text(details, amount_cents=1, reference="R"))["59"] == name


@pytest.mark.parametrize(
    "name", ["", "  ", "A" * 26, "Café", "茶店", "Joe’s", "Kopi ☕", "A\nB", "A\x00B", "A\u200bB"]
)
def test_names_a_bank_app_may_not_read_are_refused(name: str) -> None:
    with pytest.raises(DomainError) as error:
        read_details("uen", "00000000X", name)

    assert error.value.code == "VALIDATION"


@pytest.mark.parametrize(
    ("kind", "value", "saved"),
    [
        ("mobile", "00000000", "+6500000000"),
        ("mobile", "6500000000", "+6500000000"),
        ("mobile", "+65 0000-0000", "+6500000000"),
        ("uen", "00000000x", "00000000X"),
        ("uen", " 0000 00000X ", "000000000X"),
        ("uen", "00000000X0001", "00000000X0001"),
    ],
)
def test_numbers_are_saved_the_way_the_qr_needs_them(
    kind: PayNowType, value: str, saved: str
) -> None:
    assert read_details(kind, value, "SHOP").value == saved


@pytest.mark.parametrize(
    ("kind", "value"),
    [
        ("mobile", "0000000"),
        ("mobile", "000000000"),
        ("mobile", "+6000000000"),
        ("mobile", "0000000X"),
        ("mobile", "００００００００"),
        ("mobile", "٠٠٠٠٠٠٠٠"),
        ("uen", "0000000X"),
        ("uen", "00000000X00001"),
        ("uen", "00000000_"),
        ("uen", "00000000É"),
        ("uen", "+6500000000"),
        ("uen", ""),
    ],
)
def test_wrong_numbers_are_refused_without_repeating_them(kind: PayNowType, value: str) -> None:
    with pytest.raises(DomainError) as error:
        read_details(kind, value, "SHOP")

    assert error.value.code == "VALIDATION"
    assert not value or value not in error.value.message
