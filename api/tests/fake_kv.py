"""An in-memory copy of the parts of the Workers KV binding that `ImageFiles` uses.

It copies what KV did under `pywrangler dev`: an "arrayBuffer" is read as a memoryview, a missing
key is None, and deleting a missing key is not an error.
"""


class KVError(Exception):
    pass


class FakeKV:
    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}
        self.calls: list[str] = []
        self.failing: set[str] = set()

    async def put(self, key: str, value: bytes) -> None:
        self._call("put")
        assert isinstance(value, bytes)
        self.files[key] = value

    async def get(self, key: str, type: str) -> memoryview | None:
        self._call("get")
        assert type == "arrayBuffer"
        return memoryview(self.files[key]) if key in self.files else None

    async def delete(self, key: str) -> None:
        self._call("delete")
        self.files.pop(key, None)

    def _call(self, method: str) -> None:
        self.calls.append(method)
        if method in self.failing:
            raise KVError(f"KV {method.upper()} failed: 429 Too Many Requests")
