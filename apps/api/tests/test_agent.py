import json
from unittest.mock import AsyncMock

import pytest
import respx
from httpx import ASGITransport, AsyncClient, Response

from apps.api import main
from apps.api.scenarios import get_scenario, save_scenario
from apps.api.seed import seed


@pytest.fixture
def services(monkeypatch):
    seed()
    monkeypatch.delenv("LIBERTAI_API_KEY", raising=False)
    monkeypatch.setattr(main, "LIBERTAI_BASE_URL", "https://provider.test")
    listing = AsyncMock(return_value=[{"type": "function", "function": {"name": "check_delivery"}}])
    monkeypatch.setattr(main, "list_tools", listing)
    tool = AsyncMock(return_value="About 30 minutes.")
    monkeypatch.setattr(main, "call_tool", tool)
    return tool


def stream(*parts, complete=True):
    lines = ["data: " + json.dumps({"choices": [{"delta": part}]}) for part in parts]
    if complete:
        lines.append("data: [DONE]")
    return Response(200, text="\n\n".join(lines) + "\n\n", headers={"Content-Type": "text/event-stream"})


def call(name, arguments, index=0):
    return {
        "tool_calls": [{"index": index, "id": f"tool{index}", "function": {"name": name, "arguments": arguments}}]
    }


async def events(text="How long to 75011?", *, key="test", **params):
    async with AsyncClient(transport=ASGITransport(app=main.app), base_url="http://test") as client:
        response = await client.post(
            "/chat/stream",
            json={"messages": [{"role": "user", "content": text}], **params},
            headers={"X-LibertAI-API-Key": key},
        )
    assert response.headers["content-type"].startswith("application/x-ndjson")
    return [json.loads(line) for line in response.text.splitlines()]


@pytest.mark.anyio
@respx.mock
async def test_handoff_assembles_fragmented_calls_and_streams_visible_text(services):
    route = respx.post("https://provider.test/v1/chat/completions").mock(
        side_effect=[
            stream(call("route_request", '{"slug":"pizzeria"}')),
            stream(
                call("check_delivery", '{"post'),
                {"tool_calls": [{"index": 0, "function": {"arguments": 'code":"75011"}'}}]},
            ),
            stream({"reasoning_content": "private"}, {"content": "Thirty "}, {"content": "minutes."}),
        ]
    )
    result = await events(auto_route=True)
    assert next(event for event in result if event["type"] == "route")["slug"] == "pizzeria"
    assert [event["text"] for event in result if event["type"] == "delta"] == ["Thirty ", "minutes."]
    assert result[-1]["reply"]["content"] == "Thirty minutes."
    assert "private" not in str(result)
    services.assert_awaited_once_with(["pizzeria"], "check_delivery", {"postcode": "75011"})
    final_prompt = json.loads(route.calls[-1].request.content)["messages"]
    assert final_prompt[-1]["tool_call_id"] == "tool0"
    assert final_prompt[-1]["content"] == "About 30 minutes."


@pytest.mark.anyio
@respx.mock
async def test_incomplete_stream_never_executes_a_tool(services):
    respx.post("https://provider.test/v1/chat/completions").mock(
        return_value=stream(call("check_delivery", "{}"), complete=False)
    )
    result = await events(scenario="pizzeria")
    assert result[-1]["type"] == "error"
    services.assert_not_awaited()


@pytest.mark.anyio
@respx.mock
async def test_route_cannot_select_a_draft(services):
    save_scenario(get_scenario("pizzeria").model_copy(update={"published": False}))
    respx.post("https://provider.test/v1/chat/completions").mock(
        return_value=stream(call("route_request", '{"slug":"pizzeria"}'))
    )
    assert (await events(auto_route=True))[-1]["type"] == "error"
    services.assert_not_awaited()


@pytest.mark.anyio
@respx.mock
async def test_failed_discovery_duplicate_and_bad_arguments(services, monkeypatch):
    save_scenario(get_scenario("pizzeria").model_copy(update={"mcp": ["offline", "pizzeria", "other"]}))
    listing = main.list_tools.return_value
    monkeypatch.setattr(main, "list_tools", AsyncMock(side_effect=[RuntimeError(), listing, listing]))
    respx.post("https://provider.test/v1/chat/completions").mock(
        side_effect=[
            stream(
                *(
                    call("check_delivery", arg, i)
                    for i, arg in enumerate(["{", "[]", '{"postcode":"75011"}', '{"postcode": "75011"}'])
                )
            ),
            stream({"content": "Done."}),
        ]
    )
    result = await events(scenario="pizzeria")
    records = result[-1]["reply"]["tool_calls"]
    assert [r["failed"] for r in records] == [True, True, False, True]
    services.assert_awaited_once_with(["pizzeria"], "check_delivery", {"postcode": "75011"})


@pytest.mark.anyio
@respx.mock
async def test_keyless_demo_only_runs_fixed_allowed_examples(services):
    prompt = "Check pizza delivery time to 75011"
    result = await events(prompt, scenario="pizzeria", key="")
    assert result[-1]["reply"]["model"] == "local-demo"
    assert result[-1]["reply"]["content"] == "About 30 minutes."
    assert (await events("book a pizza", scenario="pizzeria", key=""))[-1]["type"] == "error"
    save_scenario(get_scenario("pizzeria").model_copy(update={"tools": []}))
    assert (await events(prompt, scenario="pizzeria", key=""))[-1]["type"] == "error"
    services.assert_awaited_once()


@pytest.mark.anyio
@respx.mock
async def test_final_synthesis_turn_has_no_tools_and_respects_scenario_model(services):
    save_scenario(get_scenario("pizzeria").model_copy(update={"model": "configured"}))
    route = respx.post("https://provider.test/v1/chat/completions").mock(
        side_effect=[
            *(
                stream(call("check_delivery", json.dumps({"postcode": code})))
                for code in ["75001", "75002", "75011"]
            ),
            stream({"content": "All three checked."}),
        ]
    )
    result = await events(scenario="pizzeria", model="override")
    assert "tools" not in json.loads(route.calls[-1].request.content)
    assert result[-1]["reply"]["model"] == "configured"
    assert services.await_count == 3
