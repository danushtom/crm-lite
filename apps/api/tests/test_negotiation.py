"""Haggling: what the agent may say to a price, and that nothing gives the lowest one away."""

from __future__ import annotations

import json
import random
from decimal import Decimal

import pytest
from dracara_ai import voice_script
from pydantic import ValidationError

from app.schemas.voice_agents import NegotiationRules
from app.services import negotiation, voice_tools
from tests.conftest import FakeDb, FakeResult

RULES = {
    "enabled": True,
    "currency": "USD",
    "items": [
        {"name": "Website", "list_price": "12000.00", "lowest_price": "9000.00", "includes": "Ten pages"},
        {"name": "Care plan", "list_price": "400", "lowest_price": "400"},
    ],
    "may_give": ["Two more weeks of support"],
    "may_ask": ["Half of it up front"],
}
WEBSITE = negotiation.find_item(RULES, "website", quoted=None, quoted_currency=None)


def haggle(*offers, item=WEBSITE):
    """What the agent answers to one offer after the other."""
    history, said = [], []
    for offer in offers:
        figure, gives = offer if isinstance(offer, tuple) else (offer, None)
        figure = negotiation.money(figure)
        reply = negotiation.answer(item, figure, history, in_return=gives)
        history.append({"their_offer": figure, "our_offer": reply.price, "in_return": gives})
        said.append((reply.kind, int(reply.price)))
    return said


def test_it_comes_down_in_smaller_and_smaller_steps_as_they_come_up():
    assert haggle(8000, 8300, 8600, 8900) == [
        ("offer", 10800), ("offer", 9900), ("offer", 9300), ("offer", 9000),
    ]


def test_it_takes_a_good_offer_and_never_asks_for_more_than_before():
    assert haggle(11000) == [("offer", 11000)]
    assert haggle(8000, 10900) == [("offer", 10800), ("offer", 10800)]
    assert haggle(13000) == [("offer", 12000)]


def test_saying_the_same_figure_again_gets_nothing():
    assert haggle(8000, 8000, 7500, None) == [("offer", 10800)] + [("hold", 10800)] * 3


def test_something_in_return_counts_as_a_step_towards_us():
    assert haggle(8000, (8000, "Half up front"), (8000, "Half up front")) == [
        ("offer", 10800), ("offer", 9900), ("hold", 9900),
    ]


def test_an_absurd_offer_moves_nothing():
    assert haggle(500, 1000) == [("hold", 12000), ("hold", 12000)]


def test_below_the_lowest_price_a_person_decides():
    assert haggle(8000, 8300, 8600, 8900, 8950)[-1] == ("refer", 9000)
    assert haggle(*[1000] * 8)[-1] == ("refer", 12000)


def test_a_fixed_price_stays_fixed():
    item = negotiation.find_item(RULES, "care plan", quoted=None, quoted_currency=None)
    assert haggle(300, 350, item=item) == [("offer", 400), ("refer", 400)]


def test_no_way_of_haggling_gets_below_the_lowest_price_or_makes_it_go_up_again():
    dice = random.Random(7)
    for _ in range(3000):
        top = dice.randint(10, 500_000)
        item = negotiation.Item("X", "USD", Decimal(top), Decimal(dice.randint(1, top)))
        offers = [
            None if dice.random() < 0.1 else (dice.uniform(0.01, top * 1.2), dice.choice([None, None, "a", "b"]))
            for _ in range(10)
        ]
        prices, history = [], []
        for offer in offers:
            figure, gives = offer or (None, None)
            figure = negotiation.money(f"{figure:.2f}") if figure else None
            reply = negotiation.answer(item, figure, history, in_return=gives)
            history.append({"their_offer": figure, "our_offer": reply.price, "in_return": gives})
            prices.append(reply.price)
        assert all(p >= item.lowest_price for p in prices)
        assert all(a >= b for a, b in zip([item.list_price, *prices], prices))


@pytest.mark.parametrize(
    "said,meant",
    [("9,500", "9500.00"), ("$9500", "9500.00"), (9500.5, "9500.50"), ("free", None), (-5, None), (0, None),
     ("NaN", None), ("1e99", None), (None, None), (True, None)],
)
def test_figures_as_a_model_may_send_them(said, meant):
    assert negotiation.money(said) == (Decimal(meant) if meant else None)


def test_items_are_found_the_way_people_say_them():
    def find(name, **kw):
        found = negotiation.find_item(RULES, name, **{"quoted": None, "quoted_currency": None, **kw})
        return found and found.name

    assert find("the website") == "Website"
    assert find("a mobile app") is None
    # Without a discount on proposals there is nothing to say about one.
    assert find("the proposal", quoted=Decimal(100)) is None
    ours = negotiation.find_item({**RULES, "quote_discount_percent": 10}, "the proposal",
                                 quoted=Decimal("50000"), quoted_currency="INR")
    assert (ours.currency, ours.lowest_price) == ("INR", Decimal("45000"))


# --- on a call ---------------------------------------------------------------------------------


def on_a_call(*rounds, lead="lead-1", rules=RULES):
    db = FakeDb({
        "GET calls": FakeResult({"id": "call-1", "organization_id": "org-1", "voice_agent_id": "va-1",
                                 "lead_id": lead, "direction": "inbound", "from_number": "+14155550123"}),
        "GET voice_agents": FakeResult({"id": "va-1", "data_access": {"tools": {}}, "negotiation": rules}),
        "GET call_offers": FakeResult([
            {"their_offer": t, "our_offer": o, "in_return": None, "result": r} for t, o, r in rounds
        ]),
        "GET leads": FakeResult({"owner_id": "owner-1"}),
    })
    return db


async def use(db, tool, **arguments):
    return await voice_tools.dispatch(
        tool, "org-1", {"call_id": "call-1", **arguments}, db, voice_agent_id="va-1", inbound=True
    )


def written(db, table):
    return [c[2]["payload"] for c in db.calls if c[0] == "POST" and c[1] == table]


@pytest.mark.asyncio
async def test_the_answer_to_an_offer_says_a_price_and_not_the_lowest_one():
    db = on_a_call()
    reply = await use(db, "check_offer", item="Website", their_offer=8000)
    assert reply["price"] == "USD 10,800"
    assert "9000" not in json.dumps(reply).replace(",", "")
    (row,) = written(db, "call_offers")
    assert (row["their_offer"], row["our_offer"], row["result"]) == ("8000.00", "10800.00", "countered")


@pytest.mark.asyncio
async def test_too_low_for_the_agent_becomes_a_task_for_a_person():
    db = on_a_call(("8900", "9000", "countered"))
    reply = await use(db, "check_offer", item="Website", their_offer=8950)
    assert reply["answer"] == "a colleague decides"
    (task,) = written(db, "tasks")
    assert task["owner_id"] == "owner-1" and "USD 8,950" in task["notes"]
    assert written(db, "notifications")


@pytest.mark.asyncio
async def test_a_price_nobody_offered_cannot_be_agreed():
    db = on_a_call(("8000", "10800", "countered"))
    assert "error" in await use(db, "agree_price", item="Website", price=9000)
    assert "error" in await use(on_a_call(), "agree_price", item="Website", price=11999)
    assert not written(db, "call_offers") and not written(db, "tasks")


@pytest.mark.asyncio
async def test_an_agreed_price_is_kept_and_somebody_sends_it():
    db = on_a_call(("8000", "10800", "countered"))
    reply = await use(db, "agree_price", item="Website", price=10800, terms="Half up front")
    assert reply["agreed"] is True
    (row,) = written(db, "call_offers")
    assert (row["result"], row["in_return"]) == ("agreed", "Half up front")
    assert written(db, "tasks")[0]["title"] == "Send in writing: Website for USD 10,800"


@pytest.mark.asyncio
async def test_without_prices_there_is_nothing_to_negotiate():
    for rules in ({}, {**RULES, "enabled": False}):
        reply = await use(on_a_call(rules=rules), "check_offer", item="Website", their_offer=1)
        assert "not enabled" in reply["error"]


def test_the_instructions_name_the_list_prices_and_hide_the_lowest():
    prompt = voice_script.compile_prompt(
        {}, persona_name="Maya", role_title="rep", organization_name="Acme", negotiation=RULES
    )
    assert "Website: USD 12,000 -- Ten pages" in prompt
    assert "Half of it up front" in prompt and "check_offer" in prompt
    assert "9000" not in prompt.replace(",", "")
    assert prompt.index("Website: USD") < prompt.index("These rules override")
    plain = voice_script.compile_prompt({}, persona_name="M", role_title="r", organization_name="A")
    assert "agree_price --" not in plain


@pytest.mark.parametrize(
    "rules",
    [
        {"enabled": True},
        {"items": [{"name": "A", "list_price": 10, "lowest_price": 11}]},
        {"items": [{"name": "A", "list_price": 10, "lowest_price": 9}] * 2},
        {"quote_discount_percent": 60},
        {"currency": "dollars"},
    ],
)
def test_rules_that_make_no_sense_are_refused(rules):
    with pytest.raises(ValidationError):
        NegotiationRules.model_validate(rules)
