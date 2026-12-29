import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

OPENAPI_PATH = ROOT / "openapi.json"


def render() -> str:
    from app.main import app

    return json.dumps(app.openapi(), indent=2) + "\n"


if __name__ == "__main__":
    OPENAPI_PATH.write_text(render())
