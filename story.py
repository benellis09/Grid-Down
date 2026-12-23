"""Pre-written story engine for Grid Down.

The story is a graph of scenes in story_data.json. Each choice names the scene it
leads to in "next". The engine applies item rules (locks and travel bonuses) and
fills the player's own details into the text. It needs no AI service to run.
"""

import json
import os

import item_rules

DATA_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "story_data.json")

_story = None


def load_story() -> dict:
    global _story
    if _story is None:
        with open(DATA_PATH, encoding="utf-8") as f:
            _story = json.load(f)
    return _story


def _render(text: str, run: dict) -> str:
    """Fill {player}, {home} and {waiting} from the run."""
    values = {
        "player": str(run.get("player_name") or "you"),
        "home": str(run.get("home_town") or "home"),
        "waiting": str(run.get("waiting_for") or "your family"),
    }
    for key, value in values.items():
        text = text.replace("{" + key + "}", value)
    return text


def _normalize(scene: dict, inventory: list[str] | None = None) -> dict:
    raw_choices = scene.get("choices") if isinstance(scene.get("choices"), list) else []
    choices = []
    for c in raw_choices[:3]:
        effects = {}
        raw_effects = c.get("effects") if isinstance(c.get("effects"), dict) else {}
        for key in ("health", "energy", "supplies", "morale", "miles", "hours"):
            try:
                effects[key] = int(raw_effects.get(key, 0) or 0)
            except (TypeError, ValueError):
                effects[key] = 0
        requires = []
        raw_requires = c.get("requires") if isinstance(c.get("requires"), list) else []
        for raw in raw_requires[:3]:
            name = item_rules.canonical_item(raw)
            if name and name not in requires:
                requires.append(name)
        choices.append(
            {
                "label": str(c.get("label", "Keep moving"))[:90],
                "detail": str(c.get("detail", ""))[:200],
                "motor_vehicle": bool(c.get("motor_vehicle")),
                "requires": requires[:2],
                "effects": effects,
                "add_items": [str(i)[:60] for i in (c.get("add_items") or [])][:3],
                "remove_items": [str(i)[:60] for i in (c.get("remove_items") or [])][:3],
                "flags": [str(f)[:80] for f in (c.get("flags") or [])][:3],
                "next": str(c.get("next", "")),
            }
        )

    # Travel items add extra miles to a choice that moves toward home. Only one
    # travel item applies. A gas can works only on a motor-vehicle choice. On a
    # motor-vehicle choice, the bicycle is left behind.
    for choice in choices:
        if choice["effects"]["miles"] > 0 and choice["next"]:
            bonus, spent, left_behind = item_rules.travel_bonus(
                inventory, bool(choice.get("motor_vehicle"))
            )
            choice["effects"]["miles"] += bonus
            for name in spent + left_behind:
                if name not in choice["remove_items"]:
                    choice["remove_items"].append(name)

    return {
        "title": str(scene.get("title", "The Road"))[:80],
        "narrative": str(scene.get("narrative", "")).strip(),
        "choices": choices,
    }


def _scene_for(scene_id: str, run: dict) -> dict:
    raw = load_story()["scenes"][scene_id]
    scene = _normalize(raw, run.get("inventory"))
    scene["title"] = _render(scene["title"], run)
    scene["narrative"] = _render(scene["narrative"], run)
    return scene


def opening_scene(run: dict) -> dict:
    return _scene_for(load_story()["start"], run)


def is_front_step(scene: dict) -> bool:
    """True when the scene is the last step before the door."""
    return scene.get("title") == load_story()["scenes"]["porch"]["title"]


# Older story data ended at one scene called "last_mile". Saved choices may still name it.
_LEGACY_NEXT = {"last_mile": "county_line"}


def next_scene(run: dict, scenes: list[dict], chosen: dict) -> dict:
    target = chosen.get("next") or ""
    target = _LEGACY_NEXT.get(target, target)
    if target not in load_story()["scenes"]:
        return fallback_scene(run)
    return _scene_for(target, run)


def ending_scene(run: dict, scenes: list[dict], outcome: str) -> dict:
    endings = load_story()["endings"]
    scene = _scene_for(endings.get(outcome, endings["giveup"]), run)
    scene["choices"] = []
    return scene


def fallback_scene(run: dict) -> dict:
    """Last resort if a choice has no valid scene to lead to, so a run never dead-ends."""
    scene = _normalize(
        {
            "title": "The Shoulder of the Road",
            "narrative": (
                "The traffic has stopped moving entirely. You stand on the shoulder with a bag "
                "over one shoulder and a long way still to go.\n\n"
                "There is nothing to do but walk."
            ),
            "choices": [
                {
                    "label": "Keep walking through the night",
                    "detail": "Distance now, at the cost of your legs.",
                    "motor_vehicle": False,
                    "effects": {"energy": -14, "health": -3, "miles": 12, "hours": 5},
                    "next": "county_line",
                }
            ],
        },
        run.get("inventory"),
    )
    scene["narrative"] = _render(scene["narrative"], run)
    return scene
