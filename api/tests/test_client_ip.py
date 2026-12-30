import pytest

from app.domain.client_ip import limit_group


@pytest.mark.parametrize(
    ("address", "group"),
    [
        ("203.0.113.7", "203.0.113.7"),
        ("2001:db8:1:2::7", "2001:db8:1:2::/64"),
        ("2001:0DB8:1:2:ffff:ffff:ffff:ffff", "2001:db8:1:2::/64"),
        ("2001:db8:1:3::7", "2001:db8:1:3::/64"),
        ("::1", "::/64"),
        ("::ffff:203.0.113.7", "203.0.113.7"),
    ],
)
def test_ipv6_addresses_share_a_limit_with_their_network(address: str, group: str) -> None:
    assert limit_group(address) == group


@pytest.mark.parametrize("address", ["", "unknown", "203.0.113.7, 203.0.113.8", "203.0.113.0/24"])
def test_anything_else_is_not_an_address(address: str) -> None:
    with pytest.raises(ValueError):
        limit_group(address)
