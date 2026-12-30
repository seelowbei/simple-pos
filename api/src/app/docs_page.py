"""The interactive API docs. Its files from jsDelivr are pinned to one version and their hashes."""

import base64
import hashlib

from starlette.requests import Request
from starlette.responses import HTMLResponse

DOCS_URL = "/api/docs"
OPENAPI_URL = "/api/openapi.json"

SWAGGER_UI = "https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.36.0"
SCRIPT_URL = f"{SWAGGER_UI}/swagger-ui-bundle.js"
SCRIPT_HASH = "sha384-fUpRgC19yPykTqzdrUbdAg8NTiu16NEKf9U12J+IJWCg8/1mEI8f2+PEIz60Wyd+"
STYLE_URL = f"{SWAGGER_UI}/swagger-ui.css"
STYLE_HASH = "sha384-z/AtSaOHGn5MJ5auAHXUypohywlIWLBZo1jeGmhdpVIbCnFhxAH92cwdV41oyINc"

START = f"""
SwaggerUIBundle({{
  url: "{OPENAPI_URL}",
  dom_id: "#swagger-ui",
  deepLinking: true,
  showExtensions: true,
  showCommonExtensions: true,
}});
"""
START_HASH = "sha256-" + base64.b64encode(hashlib.sha256(START.encode()).digest()).decode()

DOCS_PAGE = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Simple POS API</title>
<link rel="icon" href="/favicon.svg">
<link rel="stylesheet" href="{STYLE_URL}" integrity="{STYLE_HASH}" crossorigin="anonymous">
</head>
<body>
<div id="swagger-ui"></div>
<script src="{SCRIPT_URL}" integrity="{SCRIPT_HASH}" crossorigin="anonymous"></script>
<script>{START}</script>
</body>
</html>
"""

DOCS_POLICY = (
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self'; "
    f"script-src {SCRIPT_URL} '{START_HASH}'; "
    f"style-src {STYLE_URL} 'unsafe-inline'; "
    "img-src 'self' data:"
)


async def show_docs(_request: Request) -> HTMLResponse:
    return HTMLResponse(DOCS_PAGE, headers={"Content-Security-Policy": DOCS_POLICY})
