from datetime import UTC, datetime


def utc_text(moment: datetime) -> str:
    """The format of every time in the database. Its text order is also its time order."""
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
