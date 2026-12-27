"""How far an AI agent may go on a price, and what it says next.

The model talks; this module decides. An agent is told the list prices, what it may give and what
it may ask for, and that every figure has to come from ``check_offer``. It is *not* told the
lowest price, because whatever is in a prompt can be talked out of it. The lowest price only ever
leaves this module as an offer, after the caller has moved towards us.

Haggling follows a few plain rules:

* The first price is the list price. Nothing is given away before the caller names a figure.
* We come down in ever smaller steps, and only when they moved too: a better offer, or something
  in return.
* An offer that reaches what we would ask next is accepted.
* Below the lowest price a person decides. The offer is passed on instead of being lost.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import ROUND_CEILING, Decimal, InvalidOperation
from typing import Any

#: How much of the room between list price and lowest price is given up after each step.
STEPS = (Decimal("0.4"), Decimal("0.7"), Decimal("0.9"), Decimal("1"))
#: Offers below this share of the lowest price are no basis for coming down.
SERIOUS = Decimal("0.6")
#: Answers on one item in one call. More than that is a conversation for a person.
MAX_ROUNDS = 7
#: What the agent calls the price that is already in a proposal.
PROPOSAL = "the proposal"


@dataclass(frozen=True, slots=True)
class Item:
    name: str
    currency: str
    list_price: Decimal
    lowest_price: Decimal


@dataclass(frozen=True, slots=True)
class Answer:
    #: "offer" (say this price), "hold" (stay where we are) or "refer" (a person decides).
    kind: str
    price: Decimal
    final: bool = False


def money(value: Any) -> Decimal | None:
    """A positive amount from whatever the model sends: 9500, "9,500", "$9.500,00" is refused."""
    if value is None or isinstance(value, bool):
        return None
    text = str(value).strip().replace(",", "").lstrip("$€£₹ ").strip()
    try:
        amount = Decimal(text)
    except InvalidOperation:
        return None
    if not amount.is_finite() or amount <= 0 or amount >= Decimal("1e12"):
        return None
    return amount.quantize(Decimal("0.01"))


def is_on(rules: dict[str, Any] | None) -> bool:
    rules = rules or {}
    return bool(rules.get("enabled")) and bool(rules.get("items") or rules.get("quote_discount_percent"))


def find_item(
    rules: dict[str, Any], name: str | None, *, quoted: Decimal | None, quoted_currency: str | None
) -> Item | None:
    """The item the caller is talking about, by its name, or the price in their own proposal."""
    wanted = " ".join((name or "").lower().split())
    percent = Decimal(str(rules.get("quote_discount_percent") or 0))
    if quoted and percent > 0 and ("proposal" in wanted or "quote" in wanted or not rules.get("items")):
        lowest = (quoted * (100 - percent) / 100).quantize(Decimal("1"), rounding=ROUND_CEILING)
        return Item(PROPOSAL, quoted_currency or rules.get("currency") or "USD", quoted, min(lowest, quoted))
    items = rules.get("items") or []
    match = next((i for i in items if i["name"].lower() == wanted), None)
    if match is None and wanted:
        close = [i for i in items if wanted in i["name"].lower() or i["name"].lower() in wanted]
        match = close[0] if len(close) == 1 else None
    if match is None and len(items) == 1 and "proposal" not in wanted:
        match = items[0]
    if match is None:
        return None
    list_price, lowest = money(match["list_price"]), money(match["lowest_price"])
    if list_price is None or lowest is None:
        return None
    return Item(match["name"], rules.get("currency") or "USD", list_price, min(lowest, list_price))


def _neat(amount: Decimal, *, item: Item, ceiling: Decimal) -> Decimal:
    """A figure people would say: 10,850 rather than 10,832.40. Rounded up, never out of bounds."""
    unit = Decimal(1)
    for size, step in ((100_000, 1000), (10_000, 100), (1_000, 50), (100, 5)):
        if item.list_price >= size:
            unit = Decimal(step)
            break
    rounded = (amount / unit).to_integral_value(rounding=ROUND_CEILING) * unit
    return max(item.lowest_price, min(rounded, ceiling)).quantize(Decimal("0.01"))


def answer(
    item: Item, offer: Decimal | None, history: list[dict[str, Any]], *, in_return: str | None = None
) -> Answer:
    """What to say to ``offer``. ``history`` is this call's earlier rounds on the same item."""
    ours = [p for p in (money(h.get("our_offer")) for h in history) if p is not None]
    theirs = [p for p in (money(h.get("their_offer")) for h in history) if p is not None]
    standing = ours[-1] if ours else item.list_price

    if offer is not None and offer >= standing:
        return Answer("offer", standing, final=standing == item.lowest_price)
    if len(history) >= MAX_ROUNDS:
        return Answer("refer", standing)
    if offer is None:
        return Answer("hold", standing)
    if standing == item.lowest_price and ours:
        # Our last word has been said, and it is still not enough for them.
        return Answer("refer", standing)
    given_before = {(h.get("in_return") or "").strip().lower() for h in history}
    gives = bool(in_return and in_return.strip().lower() not in given_before)
    moved = not theirs or offer > max(theirs) or gives
    if not moved or offer < item.lowest_price * SERIOUS:
        return Answer("hold", standing)

    # Counted by the times we came down, so that holding the price costs us no step.
    prices = [item.list_price, *ours]
    came_down = sum(1 for before, after in zip(prices, prices[1:]) if after < before)
    share = STEPS[min(came_down, len(STEPS) - 1)]
    target = item.list_price - (item.list_price - item.lowest_price) * share
    target = _neat(target, item=item, ceiling=standing)
    if offer >= target:
        return Answer("offer", offer, final=offer == item.lowest_price)
    return Answer("offer", target, final=target == item.lowest_price)
