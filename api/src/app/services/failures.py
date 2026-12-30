import traceback
from pathlib import PurePath


def describe_failure(error: Exception) -> str:
    """Name the error and the calls that led to it. Its message may hold personal data."""
    calls = " > ".join(
        f"{PurePath(frame.filename).name}:{frame.lineno} {frame.name}"
        for frame in traceback.extract_tb(error.__traceback__)
    )
    return f"{type(error).__name__} at {calls}" if calls else type(error).__name__
