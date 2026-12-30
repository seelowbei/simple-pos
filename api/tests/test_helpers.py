from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient


def test_a_signed_in_client_can_read_and_change_data(signed_in: TestClient) -> None:
    assert signed_in.get("/api/me").json()["shop"]["shop_name"] == "Kopi Shop"
    assert signed_in.post("/api/auth/logout").status_code == 204
    assert signed_in.get("/api/me").status_code == 401


@pytest.mark.parametrize("is_demo", [0, 1])
def test_each_opened_shop_has_its_own_client(
    open_shop: Callable[..., TestClient], is_demo: int
) -> None:
    first = open_shop()
    second = open_shop(id="two", shop_name="Teh Shop", is_demo=is_demo)

    assert first.get("/api/me").json()["shop"]["shop_name"] == "Kopi Shop"
    shop = second.get("/api/me").json()["shop"]
    assert (shop["shop_name"], shop["is_demo"]) == ("Teh Shop", bool(is_demo))
