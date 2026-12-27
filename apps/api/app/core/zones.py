"""The caller's own time zone.

What counts as "today" depends on who asks. Everything that groups or filters by day goes through
here, so that a number on the dashboard and the list behind it cut the day at the same moment.
"""

from __future__ import annotations

import logging
from datetime import date, datetime, time, timedelta
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

logger = logging.getLogger(__name__)

DEFAULT_TIMEZONE = "Asia/Kolkata"


def zone_for(profile: dict[str, Any]) -> tuple[ZoneInfo, str]:
    """Resolve the caller's timezone, falling back rather than failing their request."""
    name = str(profile.get("timezone") or DEFAULT_TIMEZONE)
    try:
        return ZoneInfo(name), name
    except (ZoneInfoNotFoundError, ValueError):
        logger.warning("unknown timezone %r on user %s; using %s", name, profile.get("id"), DEFAULT_TIMEZONE)
        return ZoneInfo(DEFAULT_TIMEZONE), DEFAULT_TIMEZONE


def day_bounds(day: date, tz: ZoneInfo) -> tuple[datetime, datetime]:
    """When a day begins and when the next one does. Not 24 hours apart when the clocks change."""
    return datetime.combine(day, time.min, tz), datetime.combine(day + timedelta(days=1), time.min, tz)
