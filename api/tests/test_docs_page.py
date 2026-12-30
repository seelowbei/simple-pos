import base64
import hashlib
import re
from html.parser import HTMLParser

from fastapi.testclient import TestClient

PINNED = re.compile(
    r"https://cdn\.jsdelivr\.net/npm/swagger-ui-dist@\d+\.\d+\.\d+/[a-z-]+\.(js|css)"
)


class Page(HTMLParser):
    def __init__(self, html: str) -> None:
        super().__init__()
        self.loaded: dict[str, dict[str, str | None]] = {}
        self.inline: list[str] = []
        self.in_script = False
        self.feed(html)
        self.close()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        self.in_script = tag == "script" and "src" not in values
        if "src" in values or values.get("rel") == "stylesheet":
            self.loaded[tag] = values

    def handle_data(self, data: str) -> None:
        if self.in_script and data.strip():
            self.inline.append(data)


def test_the_docs_load_only_pinned_files_and_their_own_script(client: TestClient) -> None:
    response = client.get("/api/docs")
    page = Page(response.text)
    policy = dict(
        rule.split(" ", 1) for rule in response.headers["content-security-policy"].split("; ")
    )

    script, style = page.loaded["script"], page.loaded["link"]
    [inline] = page.inline
    inline_hash = base64.b64encode(hashlib.sha256(inline.encode()).digest()).decode()
    assert response.text.count("<script") == 2
    assert policy["script-src"] == f"{script['src']} 'sha256-{inline_hash}'"
    assert policy["style-src"] == f"{style['href']} 'unsafe-inline'"
    assert policy["default-src"] == "'none'"
    for url, attributes in ((script["src"], script), (style["href"], style)):
        assert url and PINNED.fullmatch(url)
        kind, _, value = (attributes["integrity"] or "").partition("-")
        assert (kind, len(base64.b64decode(value))) == ("sha384", 48)
        assert attributes["crossorigin"] == "anonymous"


def test_the_docs_show_the_api(client: TestClient) -> None:
    assert '"/api/openapi.json"' in client.get("/api/docs").text
    assert client.get("/api/openapi.json").json()["info"]["title"] == "Simple POS API"
