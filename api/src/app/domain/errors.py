class DomainError(Exception):
    """A broken business rule. `code` is one of the error codes in docs/spec/api.md."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
