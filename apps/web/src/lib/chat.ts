export type ChatRole = "user" | "assistant";

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

export type ToolCallRecord = {
  name: string;
  arguments: Record<string, unknown>;
  result: string;
  failed?: boolean;
};

export type AssistantMessage = {
  role: "assistant";
  content: string;
  toolCalls: ToolCallRecord[];
  demo?: boolean;
};

export type SendChatInput = {
  apiBaseUrl: string;
  messages: ChatMessage[];
  persona: string;
  model: string;
  apiKey?: string;
  scenario?: string;
};

type StreamEvent =
  | { type: "route"; slug: string; name: string }
  | { type: "status"; text: string }
  | { type: "delta"; text: string }
  | { type: "tool_start"; name: string }
  | { type: "tool_end"; call: ToolCallRecord };

type Reply = { content: string; model?: string; tool_calls?: ToolCallRecord[] };

export async function sendChatMessage(
  input: SendChatInput,
  onEvent?: (event: StreamEvent) => void,
  signal?: AbortSignal
): Promise<AssistantMessage> {
  const response = await fetch(`${input.apiBaseUrl}/chat${onEvent ? "/stream" : ""}`, {
    signal,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(input.apiKey?.trim() ? { "X-LibertAI-API-Key": input.apiKey.trim() } : {})
    },
    body: JSON.stringify({
      persona: input.persona,
      model: input.model || undefined,
      messages: input.messages.slice(-63).map(({ role, content }) => ({ role, content })),
      auto_route: Boolean(onEvent && !input.scenario),
      scenario: input.scenario
    })
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { detail?: string };
    throw new Error(typeof body.detail === "string" ? body.detail : `API request failed with ${response.status}`);
  }

  if (!onEvent) return assistant(await response.json());
  if (!response.body) throw new Error("Missing response stream.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("The connection closed before the reply finished.");
      const lines = (pending + value).split("\n");
      pending = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line) as
          StreamEvent | { type: "final"; reply: Reply } | { type: "error"; detail: string };
        if (event.type === "error") throw new Error(event.detail);
        if (event.type === "final") return assistant(event.reply);
        onEvent(event);
      }
    }
  } finally {
    await reader.cancel();
  }
}

function assistant(data: Reply): AssistantMessage {
  return {
    role: "assistant",
    content: data.content,
    toolCalls: data.tool_calls ?? [],
    ...(data.model === "local-demo" ? { demo: true } : {})
  };
}
