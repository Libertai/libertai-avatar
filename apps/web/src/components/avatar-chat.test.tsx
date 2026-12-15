import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AvatarChat from "./avatar-chat";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const example = "Check pizza delivery time to 75011";
const catalog = [{ slug: "pizzeria", name: "Tony's", suggestions: [example] }];

function mockApi(chat: (options: RequestInit) => Promise<Response>) {
  const request = vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith("/scenarios")) return Response.json({ scenarios: catalog });
    if (url.endsWith("/tts/voices")) return Response.json({ voices: [] });
    return chat(options);
  });
  vi.stubGlobal("fetch", request);
  return request;
}

it("keeps the chat usable when browser voices include nonstandard language tags", async () => {
  mockApi(vi.fn());
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => [{ lang: "piqd" }, { lang: "" }, { lang: "fr-FR" }],
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    cancel: vi.fn()
  });
  render(<AvatarChat />);
  expect(await screen.findByText("piqd")).toHaveValue("piqd");
  expect(screen.getByText("French (fr-FR)")).toHaveValue("fr-FR");
  expect(screen.getByLabelText("Message Mira")).toBeEnabled();
});

it("switches portraits and shows the tool result next to the correct reply", async () => {
  const call = { name: "check_delivery", arguments: { postcode: "75011" }, result: "Thirty minutes" };
  const chat = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          type: "final",
          reply: { content: "About half an hour.", model: "local-demo", tool_calls: [call] }
        }) + "\n"
      )
  );
  const request = mockApi(chat);
  render(<AvatarChat />);
  fireEvent.click(screen.getByRole("button", { name: "Choose Jade" }));
  expect(screen.getByLabelText("Message Jade")).toBeInTheDocument();
  fireEvent.click(await screen.findByText(example));
  expect(await screen.findByText("About half an hour.")).toBeInTheDocument();
  expect(screen.getByText("Local demo")).toBeInTheDocument();
  expect(screen.getByText("check delivery")).toBeInTheDocument();
  const [, options] = request.mock.calls.at(-1)!;
  expect(JSON.parse(String(options.body))).toMatchObject({
    scenario: "pizzeria",
    messages: [{ role: "user", content: example }]
  });
  fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
  expect(screen.queryByText("About half an hour.")).not.toBeInTheDocument();
  expect(screen.queryByText("check delivery")).not.toBeInTheDocument();
});

it("cancels the request and recovers the draft", async () => {
  mockApi(
    ({ signal }) =>
      new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")));
      })
  );
  render(<AvatarChat />);
  const input = screen.getByLabelText("Message Mira");
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.click(screen.getByTitle("Send message"));
  fireEvent.click(await screen.findByTitle("Stop response"));
  await waitFor(() => expect(input).toHaveValue("Hello"));
  expect(screen.getByRole("alert")).toHaveTextContent("Stopped");
});

it("starts in 3D and preserves the selected avatar when WebGL is unavailable", async () => {
  mockApi(vi.fn());
  render(<AvatarChat />);
  expect(await screen.findByTitle("3D unavailable. Click to retry.")).toHaveTextContent("2D");
  fireEvent.click(screen.getByLabelText("Choose Kai"));
  expect(screen.getByLabelText("Message Kai")).toBeEnabled();
  fireEvent.click(screen.getByLabelText("Switch to 3D"));
  expect(await screen.findByTitle("3D unavailable. Click to retry.")).toHaveTextContent("2D");
  expect(screen.getByLabelText("Message Kai")).toBeEnabled();
});
