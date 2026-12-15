import { afterEach, describe, expect, it, vi } from "vitest";
import { sendChatMessage } from "./chat";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("sendChatMessage", () => {
  it("posts chat payloads with optional BYO key", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ content: "Hello." })
    });
    vi.stubGlobal("fetch", fetchMock);

    const message = await sendChatMessage({
      apiBaseUrl: "http://localhost:8000",
      apiKey: " demo-key ",
      persona: "Be concise.",
      model: "hermes-3-8b-tee",
      messages: [{ role: "user", content: "Hi" }]
    });

    expect(message).toEqual({ role: "assistant", content: "Hello.", toolCalls: [] });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8000/chat",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-LibertAI-API-Key": "demo-key"
        }
      })
    );
  });

  it("uses backend error details when available", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ detail: "Missing key" })
      })
    );

    await expect(
      sendChatMessage({
        apiBaseUrl: "http://localhost:8000",
        persona: "",
        model: "model",
        messages: [{ role: "user", content: "Hi" }]
      })
    ).rejects.toThrow("Missing key");
  });
});

describe("streaming chat", () => {
  const input = {
    apiBaseUrl: "http://localhost:8000",
    persona: "Be helpful.",
    model: "",
    messages: [{ role: "user" as const, content: "Hello" }]
  };

  it("reassembles UTF-8 fragments and keeps tool logs out of the next prompt", async () => {
    const call = { name: "lookup", arguments: {}, result: "ok" };
    const events = [
      { type: "tool_end", call },
      { type: "delta", text: "Café" },
      { type: "final", reply: { content: "Café", tool_calls: [call], model: "local-demo" } }
    ];
    const bytes = new TextEncoder().encode(events.map((event) => JSON.stringify(event) + "\n").join(""));
    const body = new ReadableStream({
      start(controller) {
        for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
        controller.close();
      }
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(body));
    vi.stubGlobal("fetch", fetchMock);
    const update = vi.fn();
    const result = await sendChatMessage(
      {
        ...input,
        messages: [...Array(66).fill({ role: "assistant", content: "hi", toolCalls: [call] }), ...input.messages]
      },
      update
    );
    expect(result).toEqual({ role: "assistant", content: "Café", toolCalls: [call], demo: true });
    expect(update).toHaveBeenCalledWith(events[1]);
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(sent.messages).toHaveLength(63);
    expect(sent.messages[0]).toEqual({ role: "assistant", content: "hi" });
    expect(sent.messages.at(-1)).toEqual(input.messages[0]);
    expect(sent.model).toBeUndefined();
  });

  it("rejects a partial reply on disconnect", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"type":"delta","text":"Hello"}\n')));
    await expect(sendChatMessage(input, vi.fn())).rejects.toThrow("connection closed");
  });

  it("reports an agent error delivered in the stream", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"type":"error","detail":"Missing key"}\n')));
    await expect(sendChatMessage(input, vi.fn())).rejects.toThrow("Missing key");
  });
});
