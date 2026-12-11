"""The card's bundled translations stay in step with the integration's own translations."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from custom_components.washwise.const import BAD_CONDITION_SEVERITY

_ROOT = Path(__file__).parent.parent / "custom_components" / "washwise"
_TRANSLATIONS = sorted((_ROOT / "translations").glob("*.json"))
_CARD = (_ROOT / "frontend" / "washwise-card.js").read_text(encoding="utf-8")


def _card_dict(locale: str) -> dict[str, str]:
    """Return one locale's dictionary out of the generated ``I18N`` block."""
    block = re.search(r"// <i18n:begin>\n(.*?)\n// <i18n:end>", _CARD, re.S)
    assert block, "i18n markers missing in washwise-card.js"
    body = re.search(rf'^  "{re.escape(locale)}": \{{\n(.*?)\n  \}},$', block.group(1), re.S | re.M)
    assert body, f"locale {locale} missing from the card dictionary"
    return {
        m.group(1): json.loads(f'"{m.group(2)}"')
        for m in re.finditer(r'^    "(\w+)": "(.*)",$', body.group(1), re.M)
    }


@pytest.mark.parametrize("path", _TRANSLATIONS, ids=lambda p: p.stem)
def test_card_reason_labels_match_backend_translation(path: Path) -> None:
    """reason_* / entity_can_wash in the card are the fallback copy of the backend strings."""
    backend = json.loads(path.read_text(encoding="utf-8"))
    card = _card_dict(path.stem)
    for reason, label in backend["entity"]["sensor"]["reason"]["state"].items():
        assert card[f"reason_{reason}"] == label, f"{path.stem}: reason_{reason} drifted"
    assert card["entity_can_wash"] == backend["entity"]["binary_sensor"]["can_wash"]["name"]


@pytest.mark.parametrize("path", _TRANSLATIONS, ids=lambda p: p.stem)
def test_worst_condition_states_translated_for_every_bad_condition(path: Path) -> None:
    """The ENUM sensor's states exist, are translated, and cover exactly what it can emit."""
    states = json.loads(path.read_text(encoding="utf-8"))["entity"]["sensor"]["worst_condition"][
        "state"
    ]
    assert set(states) == set(BAD_CONDITION_SEVERITY)
    assert all(v.strip() for v in states.values())
