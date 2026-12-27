"""When an AI agent may call someone.

The law that counts is the one where the phone rings, so hours are judged in the time zone of the
person called. That is the one on the contact, or else the ones their number can belong to: an
Indian number has one, a US mobile several. Then every one of them has to allow it, because
nobody knows which is right. A number that says nothing about where it is, is not called.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import phonenumbers
from phonenumbers import timezone as number_zones

from app.core.errors import ConflictError, UnprocessableError

DEFAULT_START, DEFAULT_END = 9, 20


def normalize(number: str) -> str:
    """``+91 98450 00000`` -> ``+919845000000``. Refuses what cannot be a number anywhere."""
    try:
        parsed = phonenumbers.parse(number, None)
    except phonenumbers.NumberParseException as exc:
        raise UnprocessableError(
            "This phone number needs its country code, such as +91 or +44. Correct it on the contact.",
            code="invalid_phone_number",
        ) from exc
    if not phonenumbers.is_possible_number(parsed):
        raise UnprocessableError(
            "This is not a complete phone number. Correct it on the contact.",
            code="invalid_phone_number",
        )
    return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)


def same_number(a: str | None, b: str | None) -> bool:
    """Whether two ways of writing a number mean the same phone."""
    if not a or not b:
        return False
    if a == b:
        return True
    try:
        return normalize(a) == normalize(b)
    except UnprocessableError:
        return False


def _now() -> datetime:
    """Its own function so that tests can choose the time of day."""
    return datetime.now(timezone.utc)


def zones(number: str, contact_timezone: str | None) -> list[str]:
    if contact_timezone:
        return [contact_timezone]
    found = number_zones.time_zones_for_number(phonenumbers.parse(number, None))
    return [z for z in found if z != number_zones.UNKNOWN_TIMEZONE]


def next_opening(
    number: str,
    contact_timezone: str | None,
    *,
    start: int = DEFAULT_START,
    end: int = DEFAULT_END,
    now: datetime | None = None,
) -> datetime | None:
    """The next moment at which :func:`require_calling_hours` lets a call through, to the quarter
    of an hour. None if there is none within two days, or nobody knows where they are."""
    moment = (now or _now()).replace(second=0, microsecond=0)
    moment += timedelta(minutes=-moment.minute % 15)
    for _ in range(4 * 48):
        try:
            require_calling_hours(number, contact_timezone, start=start, end=end, now=moment)
            return moment
        except ConflictError as exc:
            if exc.code != "outside_calling_hours":
                return None
        moment += timedelta(minutes=15)
    return None


def require_calling_hours(
    number: str,
    contact_timezone: str | None,
    *,
    start: int = DEFAULT_START,
    end: int = DEFAULT_END,
    now: datetime | None = None,
) -> None:
    now = now or _now()
    places = zones(number, contact_timezone)
    if not places:
        raise ConflictError(
            "It is not known what time it is where this contact is. Set their time zone first.",
            code="unknown_timezone",
        )
    for place in places:
        try:
            local = now.astimezone(ZoneInfo(place))
        except ZoneInfoNotFoundError:
            # Newer data in the phone number library than on this server. Not knowing means no.
            raise ConflictError(
                "It is not known what time it is where this contact is. Set their time zone first.",
                code="unknown_timezone",
            ) from None
        if not start <= local.hour < end:
            where = place.replace("_", " ")
            hint = (
                "" if len(places) == 1 else " Set the contact's time zone if they are somewhere else."
            )
            raise ConflictError(
                f"It is {local:%H:%M} for them ({where}). AI calls are allowed from {start}:00 to "
                f"{end}:00 their time.{hint}",
                code="outside_calling_hours",
            )
