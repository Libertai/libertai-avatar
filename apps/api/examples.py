"""Read-only prompts that can run against the bundled demo servers without inference."""

from __future__ import annotations

from typing import TYPE_CHECKING

from apps.api.mcp_registry import load_servers

if TYPE_CHECKING:
    from apps.api.scenarios import Scenario

EXAMPLES = {
    "flights": {
        "Find flights from Paris to London tomorrow": (
            "search_flights",
            {"origin": "CDG", "destination": "LHR", "day_offset": 1},
        ),
        "Which airports do you serve?": ("list_airports", {}),
    },
    "pizzeria": {
        "Check pizza delivery time to 75011": ("check_delivery", {"postcode": "75011"}),
        "Where is my order A417?": ("check_order", {"order_number": "A417"}),
    },
    "telecom": {
        "Compare upgrades for account 40012345": ("list_upgrades", {"account_number": "40012345"}),
        "Check network issues in 75011": ("check_network", {"postcode": "75011"}),
    },
    "clinic": {
        "Quels médecins sont disponibles ?": ("list_doctors", {}),
        "Quels sont les créneaux du Dr Moreau demain ?": (
            "list_availability",
            {"doctor": "dr-moreau", "day_offset": 1},
        ),
    },
}


def examples_for(scenario: Scenario) -> dict[str, tuple[str, dict]]:
    slug = scenario.slug
    if slug not in EXAMPLES or scenario.mcp != [slug] or not scenario.published:
        return {}
    server = load_servers().get(slug)
    if not server or server.transport != "stdio" or server.command != "python":
        return {}
    if server.args != [f"apps/api/mcp_servers/{slug}.py"] or server.env:
        return {}
    return {
        text: action
        for text, action in EXAMPLES[slug].items()
        if scenario.tools is None or action[0] in scenario.tools
    }
