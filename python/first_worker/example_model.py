"""Synthetic timesheet. Each row has an entry ID, minutes and hourly cents."""

INPUT = (("A", 45, 12000), ("B", 30, 9000), ("A", 45, 12000))


def calculate(rows):
    """Ignore exact repeats and round each unique charge to the nearest cent."""
    entries = {}
    for key, minutes, rate in rows:
        if type(minutes) is not int or type(rate) is not int or minutes < 0 or rate < 0:
            raise ValueError("Expected nonnegative whole minutes and cents")
        item = (minutes, rate)
        if entries.setdefault(key, item) != item:
            raise ValueError("Conflicting entries for one ID")
    return {
        "duplicates": len(rows) - len(entries),
        "minutes": sum(minutes for minutes, _ in entries.values()),
        "totalCents": sum((minutes * rate + 30) // 60 for minutes, rate in entries.values()),
    }
