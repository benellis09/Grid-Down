"""Rules for useful items in Grid Down.

Useful items have real effects:
- travel items (with "miles_bonus") add extra miles when the player moves toward home;
- only one travel item gives its bonus, and a gas can works only on a drive or other
  motor-vehicle choice;
- on a motor-vehicle choice the bicycle is left behind;
- key and tool items unlock choices that list them in "requires";
- items with "consumed_on_use" are spent when they unlock a choice or add miles.
"""

import re

USEFUL_ITEMS = {
    "bicycle": {
        "miles_bonus": 8,
        "consumed_on_use": False,
        "hint": "+8 mi each time you travel toward home. Left behind if you drive",
    },
    "gas can": {
        "miles_bonus": 15,
        "consumed_on_use": True,
        "hint": "+15 mi once, on a drive or other motor vehicle",
    },
    "brass key": {
        "consumed_on_use": True,
        "hint": "Opens one locked door",
    },
    "crowbar": {
        "consumed_on_use": False,
        "hint": "Forces open any door or lock. Never breaks",
    },
}

_ARTICLES = re.compile(r"^(a|an|the|one|some)\s+")


def clean_name(raw: object) -> str:
    """Lowercase a name, drop its article, and collapse punctuation and spaces."""
    name = re.sub(r"[^a-z0-9 ]+", " ", str(raw).lower())
    name = re.sub(r"\s+", " ", name).strip()
    return _ARTICLES.sub("", name)


def canonical_item(raw: object) -> str | None:
    """Return the useful item name for a free-text item, or None for an ordinary item."""
    name = clean_name(raw)
    if re.search(r"\b(bicycle|bike)\b", name):
        return "bicycle"
    if re.search(r"\b(gas can|can of gas|gasoline|petrol|fuel can|jerry ?can)\b", name):
        return "gas can"
    if re.search(r"\b(crowbar|pry ?bar)\b", name):
        return "crowbar"
    if re.search(r"\bkey\b", name):
        return "brass key"
    return None


def owned_useful(inventory: list[str] | None) -> list[str]:
    """Useful items the player carries, in inventory order, without repeats."""
    owned: list[str] = []
    for raw in inventory or []:
        name = canonical_item(raw)
        if name and name not in owned:
            owned.append(name)
    return owned


def travel_bonus(
    inventory: list[str] | None,
    motor_vehicle: bool = False,
) -> tuple[int, list[str], list[str]]:
    """Extra miles gained on a move toward home, items used up, and items left behind.

    Only one travel item gives its bonus. A gas can works only on a drive or other
    motor-vehicle choice. On a motor-vehicle choice, the bicycle stays behind.
    The story marks motor-vehicle choices itself.
    """
    owned = owned_useful(inventory)
    if motor_vehicle:
        left_behind = ["bicycle"] if "bicycle" in owned else []
        if "gas can" in owned:
            return USEFUL_ITEMS["gas can"]["miles_bonus"], ["gas can"], left_behind
        return 0, [], left_behind
    if "bicycle" in owned:
        return USEFUL_ITEMS["bicycle"]["miles_bonus"], [], []
    return 0, [], []


def missing_requirements(inventory: list[str] | None, requires: list[str] | None) -> list[str]:
    """Useful items a choice needs that the player does not carry."""
    owned = set(owned_useful(inventory))
    missing: list[str] = []
    for raw in requires or []:
        name = canonical_item(raw)
        if name and name not in owned and name not in missing:
            missing.append(name)
    return missing


def add_to_inventory(inventory: list[str], raw: object) -> None:
    """Add an item in place. Useful items use their exact name and are never added twice."""
    useful = canonical_item(raw)
    if useful:
        if any(canonical_item(entry) == useful for entry in inventory):
            return
        inventory.append(useful)
        return
    name = re.sub(r"\s+", " ", str(raw)).strip()[:60]
    if name and name not in inventory:
        inventory.append(name)


def remove_from_inventory(inventory: list[str], raw: object) -> list[str]:
    """Return a new inventory list without the item. Useful items match by their exact name."""
    useful = canonical_item(raw)
    if useful:
        return [entry for entry in inventory if canonical_item(entry) != useful]
    name = re.sub(r"\s+", " ", str(raw)).strip()
    return [entry for entry in inventory if entry != name]
