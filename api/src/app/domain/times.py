from datetime import UTC, date, datetime, timedelta, timezone

SINGAPORE = timezone(timedelta(hours=8))


def utc_text(moment: datetime) -> str:
    """The format of every time in the database. Its text order is also its time order."""
    return moment.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def singapore_day(moment: datetime) -> str:
    return moment.astimezone(SINGAPORE).date().isoformat()


def singapore_day_start(day: date) -> str:
    """The first second of a Singapore day, as UTC text."""
    if day == date.min:
        return ""
    return f"{(day - timedelta(days=1)).isoformat()}T16:00:00Z"


def singapore_day_end(day: date) -> str:
    """The last second of a Singapore day, as UTC text."""
    return f"{day.isoformat()}T15:59:59Z"
