"use client";

import {
  ArrowUp,
  ArrowUpRight,
  AudioLines,
  Box,
  ChevronDown,
  Headphones,
  LayoutGrid,
  Loader2,
  Maximize,
  MessageSquareText,
  Mic,
  MicOff,
  Minimize,
  Pizza,
  Plane,
  RotateCcw,
  Settings,
  Square,
  Stethoscope,
  Volume2,
  VolumeX,
  X,
  Wrench
} from "lucide-react";
import dynamic from "next/dynamic";
import Portrait from "./portrait";
import WebGLStage from "./webgl-stage";
import { PORTRAITS, builtInAvatar, humanPreview, portraitFor, portraitUrl } from "../lib/portraits";
import Link from "next/link";
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import { articulationTrack, articulationAt, browserArticulation } from "../lib/articulation";
import { sendChatMessage, type ToolCallRecord } from "../lib/chat";
import { fetchScenarios, type ScenarioSummary } from "../lib/scenarios";
import {
  fetchServerVoices,
  languageLabel,
  synthesizeSpeech,
  toBcp47,
  thinkingAloud,
  visemeWeightsAt,
  voicePreviewText,
  type ServerVoice,
  type Viseme
} from "../lib/tts";
import styles from "../app/page.module.css";

const HumanStage = dynamic(() => import("./human-stage"), { ssr: false });
const VrmStage = dynamic(() => import("./vrm-stage"), { ssr: false });

type Role = "user" | "assistant";

type Engine = "browser" | "server";

type Message = {
  role: Role;
  content: string;
  toolCalls?: ToolCallRecord[];
  demo?: boolean;
};

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
const DEFAULT_MODEL = process.env.NEXT_PUBLIC_LIBERTAI_MODEL ?? "";

const AVATAR_PRESETS = [
  {
    name: "Rose",
    license: "CC0",
    url: "https://arweave.net/Ea1KXujzJatQgCFSMzGOzp_UtHqB1pyia--U3AtkMAY",
    thumbnail: "https://arweave.net/MsKV9G8Dvzv1rOfU8aCLlxZ2PtzQ-J9ijkdkFU-ExPo"
  },
  {
    name: "Polydancer",
    license: "CC0",
    url: "https://arweave.net/jPOg-G0MPH55ZQmamFhT9f8cHn-hjeAQ0mRO5gWeKMQ",
    thumbnail: "https://arweave.net/SUPfb9dzBeLUUpJaEjGPGDkEE_6PylCs3_wU_Em69LM"
  },
  {
    name: "Robert",
    license: "CC0",
    url: "https://arweave.net/gwG7w4bY-A5c3R6A6GOz3xBCgbPvkFQmqPIDtvnNsYI",
    thumbnail: "https://arweave.net/LSVaeYnJnZzdlqu9C9Jm0BHf4wC8EZoqkZhMLdizrv8"
  }
] as const;

const DEFAULT_VRM_URL = process.env.NEXT_PUBLIC_DEFAULT_VRM_URL;
const SPEECH_SPEEDS = [0.75, 1, 1.5] as const;
const DEFAULT_LANGUAGE = "en-US";
// Long enough that a fast reply never triggers it, short enough to cover a tool call.
const FILLER_DELAY_MS = 1200;

/** Voices whose language matches, preferring an exact tag and falling back to the base language. */
function matchLanguage<T>(items: T[], language: string, tagOf: (item: T) => string): T[] {
  const base = language.split("-")[0];
  const exact = items.filter((item) => tagOf(item) === language);
  if (exact.length > 0) {
    return exact;
  }
  return items.filter((item) => tagOf(item).split("-")[0] === base);
}
function Unavailable({ onFailure }: { onFailure: () => void }) {
  useEffect(onFailure, [onFailure]);
  return null;
}

export default function AvatarChat({ scenario }: { scenario?: ScenarioSummary }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [catalog, setCatalog] = useState<ScenarioSummary[]>([]);
  const [task, setTask] = useState<ScenarioSummary>();
  const active = scenario ?? task;
  const [expanded, setExpanded] = useState(false);
  const [progress, setProgress] = useState("");
  const [partial, setPartial] = useState("");
  const pending = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState("");
  const [persona, setPersona] = useState(
    "You are a helpful embodied AI avatar. Keep replies conversational and concise."
  );
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [avatarUrl, setAvatarUrl] = useState(
    scenario?.avatar || DEFAULT_VRM_URL || `human:${portraitFor(scenario?.slug)}`
  );
  const [unavailable, setUnavailable] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const muted = useRef(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechRecognition, setSpeechRecognition] = useState<ReturnType<typeof getSpeechRecognition>>(null);
  const [avatarFileName, setAvatarFileName] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceUri, setVoiceUri] = useState("");
  const [serverVoices, setServerVoices] = useState<ServerVoice[]>([]);
  const [serverVoiceId, setServerVoiceId] = useState(scenario?.voice ?? "");
  const [enginePreference, setEnginePreference] = useState<Engine | null>(null);
  const [speed, setSpeed] = useState(scenario?.speed ?? 1);
  const [language, setLanguage] = useState(scenario?.language ?? DEFAULT_LANGUAGE);
  const [speaker, setSpeaker] = useState(0);
  const [gestureUrl, setGestureUrl] = useState("");
  const [gestureFileName, setGestureFileName] = useState<string | null>(null);
  const [toolCalls, setToolCalls] = useState<ToolCallRecord[]>([]);
  const objectUrlRef = useRef<string | null>(null);
  const gestureUrlRef = useRef<string | null>(null);
  const keepAliveRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const transcriptRef = useRef("");
  const turnRef = useRef(0);
  const prefixRef = useRef("");
  const micDotRef = useRef<HTMLSpanElement>(null);
  const micMeterRef = useRef<{ stream: MediaStream; context: AudioContext; frame: number } | null>(null);
  const browserTrack = useRef<{ track: ReturnType<typeof browserArticulation>; startedAt: number } | null>(null);
  const audioRef = useRef<{
    context: AudioContext;
    source: AudioBufferSourceNode;
    analyser: AnalyserNode;
    visemes: Viseme[];
    track: ReturnType<typeof articulationTrack>;
    startedAt: number;
  } | null>(null);
  const levelsRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(0));

  const canSpeak = voices.length > 0;
  const canListen = Boolean(speechRecognition);
  const portrait = builtInAvatar(avatarUrl || "human:mira");
  const is3D = !avatarUrl.startsWith("portrait:") && !unavailable;
  const preview = is3D ? humanPreview : portraitUrl;
  const toggleLabel = is3D ? "Switch to portrait" : "Switch to 3D";
  const selectedPreset = AVATAR_PRESETS.find((preset) => preset.url === avatarUrl);

  const name = portrait?.name ?? selectedPreset?.name ?? "Avatar";
  const thumbnail = portrait ? preview(portrait.id) : selectedPreset?.thumbnail;
  const greeting = scenario?.greeting || `Hi, I’m ${name}! How can I help you today?`;
  const prompts = active
    ? (active.suggestions?.map((text) => ({ text, source: active })) ?? [])
    : ["flights", "pizzeria", "telecom"].flatMap((slug) => {
        const source = catalog.find((s) => s.slug === slug);
        const text = source?.suggestions?.[0];
        return source && text ? [{ text, source }] : [];
      });
  const languages = [
    ...new Set([
      language,
      DEFAULT_LANGUAGE,
      ...serverVoices.map((voice) => toBcp47(voice.language)),
      ...voices.map((voice) => voice.lang)
    ])
  ]
    .filter(Boolean)
    .sort();

  const browserVoicesForLanguage = matchLanguage(voices, language, (voice) => voice.lang);
  const serverVoicesForLanguage = matchLanguage(serverVoices, language, (voice) => toBcp47(voice.language));
  const selectedVoice =
    browserVoicesForLanguage.find((voice) => voice.voiceURI === voiceUri) ?? browserVoicesForLanguage[0];
  const defaultSpeaker =
    portrait?.id === "jade"
      ? "en_US-lessac-high"
      : portrait?.id === "mira"
        ? "en_US-amy-medium"
        : "en_US-ryan-high";
  const selectedServerVoice =
    serverVoicesForLanguage.find((voice) => voice.id === (serverVoiceId || defaultSpeaker)) ??
    serverVoicesForLanguage[0];

  // Prefer locally timed speech and fall back when a language has only one engine.
  const preferred = enginePreference ?? (selectedServerVoice ? "server" : "browser");
  const engine: Engine =
    preferred === "browser" ? (selectedVoice ? "browser" : "server") : selectedServerVoice ? "server" : "browser";
  const canPlayVoice = engine === "browser" ? Boolean(selectedVoice) : Boolean(selectedServerVoice);

  useEffect(() => {
    if (!scenario)
      void fetchScenarios(API_BASE_URL)
        .then(setCatalog)
        .catch(() => setCatalog([]));
    setSpeechRecognition(() => getSpeechRecognition());
    fetchServerVoices(API_BASE_URL)
      .then(setServerVoices)
      .catch(() => setServerVoices([]));
  }, [scenario]);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, partial, progress, error]);

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);

  useEffect(() => {
    if (!("speechSynthesis" in window)) {
      return;
    }

    const synth = window.speechSynthesis;
    const syncVoices = () => setVoices(synth.getVoices());
    syncVoices();
    synth.addEventListener("voiceschanged", syncVoices);

    return () => {
      synth.removeEventListener("voiceschanged", syncVoices);
      synth.cancel();
    };
  }, []);

  useEffect(() => {
    return () => {
      pending.current?.abort();
      pending.current = null;
      turnRef.current = -1;
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      if (gestureUrlRef.current) {
        URL.revokeObjectURL(gestureUrlRef.current);
      }
      if (keepAliveRef.current !== null) {
        window.clearInterval(keepAliveRef.current);
      }
      if (audioRef.current) {
        audioRef.current.source.onended = null;
        void audioRef.current.context.close();
      }
      const meter = micMeterRef.current;
      if (meter) {
        micMeterRef.current = null;
        cancelAnimationFrame(meter.frame);
        for (const track of meter.stream.getTracks()) {
          track.stop();
        }
        void meter.context.close();
      }
    };
  }, []);

  function selectAvatarUrl(url: string) {
    if (objectUrlRef.current && objectUrlRef.current !== url) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
      setAvatarFileName(null);
    }
    stopSpeaking();
    setUnavailable(false);
    setAvatarUrl(url);
  }

  function selectGestureUrl(url: string) {
    if (gestureUrlRef.current && gestureUrlRef.current !== url) {
      URL.revokeObjectURL(gestureUrlRef.current);
      gestureUrlRef.current = null;
    }
    if (!url) {
      setGestureFileName(null);
    }
    setGestureUrl(url);
  }

  function onGestureFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const url = URL.createObjectURL(file);
    selectGestureUrl(url);
    gestureUrlRef.current = url;
    setGestureFileName(file.name);
    event.target.value = "";
  }

  function onAvatarFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const url = URL.createObjectURL(file);
    selectAvatarUrl(url);
    objectUrlRef.current = url;
    setAvatarFileName(file.name);
    event.target.value = "";
  }

  function reset() {
    pending.current?.abort();
    pending.current = null;
    stopDictation();
    stopSpeaking();
    setTask(undefined);
    setMessages([]);
    setToolCalls([]);
    setIsLoading(false);
    setError(null);
    setDraft("");
    setPartial("");
  }

  async function sendMessage(content: string, source = active) {
    const trimmed = content.trim();
    source ??= catalog.find((item) => item.suggestions?.includes(trimmed));
    if (!trimmed || pending.current) return;
    stopDictation();
    stopSpeaking();
    if (!scenario) setTask(source);
    const controller = new AbortController();
    pending.current = controller;
    setToolCalls([]);
    const nextMessages: Message[] = [...messages, { role: "user", content: trimmed }];
    setMessages(nextMessages);
    setDraft("");
    setError(null);
    setPartial("");
    setProgress("Thinking");
    setIsLoading(true);
    const turn = turnRef.current;
    const filler = source
      ? window.setTimeout(() => {
          if (turnRef.current === turn) speak(thinkingAloud(language), turn);
        }, FILLER_DELAY_MS)
      : null;

    try {
      const assistant = await sendChatMessage(
        {
          apiBaseUrl: API_BASE_URL,
          apiKey,
          persona: source ? "" : `${persona}\nYour name is ${name}. Reply in ${languageLabel(language)}.`,
          model,
          messages: nextMessages,
          scenario: source?.slug
        },
        (event) => {
          if (controller.signal.aborted) return;
          if (event.type === "delta") setPartial((previous) => previous + event.text);
          if (event.type === "route") {
            setTask(catalog.find((item) => item.slug === event.slug));
            setProgress(event.name);
          }
          if (event.type === "status") setProgress(event.text);
          if (event.type !== "delta") setPartial("");
          if (event.type === "tool_start") setProgress(`Running ${event.name.replaceAll("_", " ")}`);
          if (event.type === "tool_end") setToolCalls((calls) => [...calls, event.call]);
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      setMessages([...nextMessages, assistant]);
      stopSpeaking();
      speak(assistant.content);
    } catch (err) {
      if (pending.current !== controller) return;
      stopSpeaking();
      setError(
        controller.signal.aborted
          ? "Stopped. Any completed actions still apply."
          : err instanceof TypeError
            ? "Cannot reach the avatar API. Check the server connection."
            : err instanceof Error
              ? err.message
              : "The request failed."
      );
      setMessages(messages);
      setDraft((current) => current || trimmed);
      if (!messages.length) setTask(undefined);
    } finally {
      if (filler !== null) window.clearTimeout(filler);
      if (pending.current === controller) {
        pending.current = null;
        setPartial("");
        setIsLoading(false);
      }
    }
  }

  function stopSpeaking() {
    turnRef.current++;
    browserTrack.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (keepAliveRef.current !== null) {
      window.clearInterval(keepAliveRef.current);
      keepAliveRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.source.onended = null;
      audioRef.current.source.stop();
      void audioRef.current.context.close();
      audioRef.current = null;
    }
    setIsSpeaking(false);
  }

  function speak(text: string, turn?: number) {
    if (muted.current || !canPlayVoice || !text.trim()) {
      return;
    }
    utter(text, turn);
  }

  function utter(text: string, turn = turnRef.current) {
    if (turn !== turnRef.current) return;
    stopSpeaking();
    if (engine === "server") {
      void utterOnServer(text, turnRef.current);
      return;
    }
    utterInBrowser(text);
  }

  async function utterOnServer(text: string, turn: number) {
    if (!selectedServerVoice) {
      setError("No server voices are available. Add a Piper .onnx voice file to apps/api/voices.");
      return;
    }

    try {
      const speech = await synthesizeSpeech({
        apiBaseUrl: API_BASE_URL,
        text,
        voice: selectedServerVoice.id,
        speed,
        speaker: speaker < selectedServerVoice.speakers ? speaker : 0
      });
      // The turn moved on while this was synthesizing: playing it now would stop whatever
      // is speaking and talk over the answer.
      if (turnRef.current !== turn) {
        return;
      }
      const context = new AudioContext();
      const buffer = await context.decodeAudioData(speech.audio);
      if (turnRef.current !== turn) {
        void context.close();
        return;
      }
      const source = context.createBufferSource();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      levelsRef.current = new Uint8Array(analyser.frequencyBinCount);

      source.buffer = buffer;
      source.connect(analyser);
      analyser.connect(context.destination);
      source.onended = stopSpeaking;

      const track = articulationTrack(speech.visemes);
      const startedAt = context.currentTime;
      audioRef.current = { context, source, analyser, visemes: speech.visemes, track, startedAt };
      setIsSpeaking(true);
      source.start();
    } catch (err) {
      if (turnRef.current !== turn) return;
      stopSpeaking();
      setError(err instanceof Error ? err.message : "Server speech synthesis failed.");
    }
  }

  /** Mouth shapes for the current instant: phoneme-accurate when the server supplied a
   *  timeline, amplitude-driven otherwise, and null when nothing is playing. */
  function mouthShapes(): Record<string, number> | null {
    const playing = audioRef.current;
    if (!playing) {
      return null;
    }

    if (playing.visemes.length > 0) {
      return visemeWeightsAt(playing.visemes, playing.context.currentTime - playing.startedAt);
    }

    playing.analyser.getByteTimeDomainData(levelsRef.current);
    let peak = 0;
    for (const sample of levelsRef.current) {
      peak = Math.max(peak, Math.abs(sample - 128));
    }
    return { aa: Math.min(1, (peak / 128) * 2.2), ih: 0, ou: 0, ee: 0, oh: 0 };
  }

  function humanMouthShapes() {
    const playing = audioRef.current;
    if (playing?.track.length) {
      return articulationAt(playing.track, playing.context.currentTime - playing.startedAt);
    }
    const browser = browserTrack.current;
    return browser ? browser.track.sample((performance.now() - browser.startedAt) / 1000) : mouthShapes();
  }

  function utterInBrowser(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }

    const synth = window.speechSynthesis;
    if (!selectedVoice) {
      setError("No system speech voices are installed, so the reply cannot be spoken.");
      return;
    }

    const turn = turnRef.current;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = selectedVoice;
    utterance.lang = selectedVoice.lang;
    utterance.rate = speed;
    const track = browserArticulation(text, speed);
    utterance.onboundary = (event) => {
      const browser = browserTrack.current;
      if (browser?.track === track && event.name === "word")
        track.align(event.charIndex, (performance.now() - browser.startedAt) / 1000);
    };
    utterance.onstart = () => {
      if (turn !== turnRef.current) return;
      browserTrack.current = { track, startedAt: performance.now() };
      setIsSpeaking(true);
      keepAliveRef.current = window.setInterval(() => synth.resume(), 10_000);
    };
    utterance.onend = () => {
      if (turn === turnRef.current) stopSpeaking();
    };
    utterance.onerror = (event) => {
      if (turn !== turnRef.current) return;
      stopSpeaking();
      setError(`Speech synthesis failed: ${event.error}`);
    };

    synth.speak(utterance);
  }

  async function startMicMeter(recognition: SpeechRecognition) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (recognition !== recognitionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      context.createMediaStreamSource(stream).connect(analyser);

      const samples = new Uint8Array(analyser.frequencyBinCount);
      const measure = () => {
        analyser.getByteTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) {
          peak = Math.max(peak, Math.abs(sample - 128));
        }
        micDotRef.current?.style.setProperty("--mic-level", Math.min(1, (peak / 128) * 3).toFixed(2));
        if (micMeterRef.current) {
          micMeterRef.current.frame = requestAnimationFrame(measure);
        }
      };

      micMeterRef.current = { stream, context, frame: requestAnimationFrame(measure) };
    } catch {
      // The level meter is decorative; dictation still works without microphone metering.
    }
  }

  function stopMicMeter() {
    const meter = micMeterRef.current;
    if (!meter) {
      return;
    }

    micMeterRef.current = null;
    cancelAnimationFrame(meter.frame);
    for (const track of meter.stream.getTracks()) {
      track.stop();
    }
    void meter.context.close();
  }

  function stopDictation() {
    const recognition = recognitionRef.current;
    if (recognition) {
      recognitionRef.current = null;
      recognition.onend = null;
      recognition.onresult = null;
      recognition.stop();
    }

    stopMicMeter();
    transcriptRef.current = "";
    prefixRef.current = "";
    setIsListening(false);
  }

  function toggleListening() {
    if (!speechRecognition) {
      return;
    }

    if (recognitionRef.current) {
      const dictated = transcriptRef.current.trim();
      stopDictation();
      if (dictated) {
        void sendMessage(dictated);
      }
      return;
    }

    stopSpeaking();
    const recognition = new speechRecognition();
    recognition.lang = language;
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onstart = () => {
      if (recognitionRef.current !== recognition) return;
      setIsListening(true);
      void startMicMeter(recognition);
    };
    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      stopMicMeter();
      setIsListening(false);
      if (event.error !== "aborted" && event.error !== "no-speech") {
        setError(`Microphone error: ${event.error}`);
      }
    };
    recognition.onresult = (event: SpeechRecognitionEvent) => {
      const transcript = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      transcriptRef.current = [prefixRef.current, transcript].filter(Boolean).join(" ");
      setDraft(transcriptRef.current);
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      stopMicMeter();
      setIsListening(false);
    };

    recognitionRef.current = recognition;
    transcriptRef.current = "";
    prefixRef.current = draft.trim();
    recognition.start();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(draft);
  }

  const state = isListening ? "Listening" : isSpeaking ? "Speaking" : isLoading ? "Thinking" : "Ready";
  const micLabel = !canListen
    ? "Speech recognition unavailable"
    : isListening
      ? "Stop recording and send"
      : "Start recording";
  const voiceLabel = !canPlayVoice ? "Configure speech voices" : voiceEnabled ? "Mute voice" : "Enable voice";
  const avatar = (
    <span className={styles.face} style={{ backgroundImage: thumbnail ? `url(${thumbnail})` : undefined }} />
  );
  const displayed: Message[] = [{ role: "assistant", content: greeting }, ...messages];
  const canSuggest = !isLoading && (!messages.length || messages.at(-1)?.demo);

  function trace(calls: ToolCallRecord[]) {
    return calls.map((call, index) => (
      <details className={styles.trace} key={index}>
        <summary>
          <Wrench size={14} />
          {call.name.replaceAll("_", " ")}
          {call.failed && " (failed)"}
          <ChevronDown size={14} />
        </summary>
        <code>{JSON.stringify(call.arguments)}</code>
        <div dir="auto">{call.result}</div>
      </details>
    ));
  }

  return (
    <main className={styles.shell}>
      <nav className={styles.nav}>
        <Link className={styles.brand} href="/" aria-label="LibertAI Avatar home">
          <svg width="35" height="35" viewBox="0 0 36 36" fill="none" aria-hidden="true">
            <path
              d="M3 19C3 9 10 5 17 10L28 18C36 24 30 35 21 29L10 21C2 15 8 4 17 10"
              stroke="#ad95ff"
              strokeWidth="4.3"
              strokeLinecap="round"
            />
            <path
              d="M33 17C33 27 26 31 19 26L8 18C0 12 6 1 15 7L26 15C34 21 28 32 19 26"
              stroke="#dacbff"
              strokeWidth="4.3"
              strokeLinecap="round"
            />
          </svg>
          <strong>LibertAI</strong>
          <span>Avatar</span>
        </Link>
        <div className={styles.navActions}>
          <Link href="/scenarios" title="Scenarios">
            <LayoutGrid size={17} />
            Scenarios
          </Link>
          <button type="button" onClick={() => dialog.current?.showModal()} aria-label="Settings" title="Settings">
            <Settings size={19} />
            <span>Settings</span>
          </button>
        </div>
      </nav>
      <div className={styles.workspace}>
        <section className={expanded ? styles.expanded : styles.stage} aria-label="Avatar stage">
          {portrait && is3D ? (
            <div className={styles.model} style={{ backgroundImage: `url(${humanPreview(portrait.id)})` }}>
              <WebGLStage resetKey={portrait.id} fallback={<Unavailable onFailure={() => setUnavailable(true)} />}>
                <HumanStage
                  id={portrait.id}
                  speaking={isSpeaking}
                  listening={isListening}
                  thinking={isLoading}
                  speed={speed}
                  mouthShapes={humanMouthShapes}
                />
              </WebGLStage>
            </div>
          ) : portrait ? (
            <Portrait
              key={portrait.id}
              id={portrait.id}
              speaking={isSpeaking}
              mouthShapes={mouthShapes}
              speed={speed}
            />
          ) : (
            <VrmStage
              avatarUrl={avatarUrl}
              isSpeaking={isSpeaking}
              mouthShapes={mouthShapes}
              gestureUrl={gestureUrl}
              setError={setError}
              fallback={<div className={styles.fallback}>3D avatar unavailable. Select a portrait below.</div>}
            />
          )}
          <div className={styles.shade} />
          <div className={styles.stageTop}>
            <span className={styles.status} role="status">
              <i />
              {state}
            </span>
            <div className={styles.media}>
              {portrait && (
                <button
                  type="button"
                  className={styles.mode}
                  aria-label={toggleLabel}
                  title={unavailable ? "3D unavailable. Click to retry." : toggleLabel}
                  onClick={() => {
                    setUnavailable(false);
                    setAvatarUrl(`${is3D ? "portrait" : "human"}:${portrait.id}`);
                  }}
                >
                  <Box size={16} />
                  {is3D ? "3D" : "2D"}
                </button>
              )}
              <button
                type="button"
                title={voiceLabel}
                aria-label={voiceLabel}
                onClick={() => {
                  if (!canPlayVoice) return dialog.current?.showModal();
                  if (voiceEnabled) stopSpeaking();
                  muted.current = voiceEnabled;
                  setVoiceEnabled(!voiceEnabled);
                }}
              >
                {voiceEnabled && canPlayVoice ? <Volume2 size={19} /> : <VolumeX size={19} />}
              </button>
              <button
                type="button"
                onClick={() => setExpanded(!expanded)}
                title={expanded ? "Exit full screen" : "Expand avatar"}
              >
                {expanded ? <Minimize size={18} /> : <Maximize size={18} />}
              </button>
            </div>
          </div>
          <div className={styles.stageBottom}>
            <div className={styles.identity}>
              <h1>
                {name}
                <AudioLines size={25} className={isSpeaking ? styles.pulse : undefined} />
              </h1>
              <div>{active?.name ?? "AI assistant"}</div>
            </div>
            <div className={styles.switcher} role="group" aria-label="Choose avatar">
              {PORTRAITS.map(({ id, name: label }) => (
                <button
                  key={id}
                  type="button"
                  title={label}
                  aria-label={`Choose ${label}`}
                  aria-pressed={portrait?.id === id}
                  onClick={() => selectAvatarUrl(`${is3D ? "human" : "portrait"}:${id}`)}
                  style={{ backgroundImage: `url(${preview(id)})` }}
                />
              ))}
            </div>
          </div>
        </section>

        <aside className={styles.panel} aria-label="Avatar chat">
          <header className={styles.panelHead}>
            <h2>
              <MessageSquareText size={20} />
              Conversation
            </h2>
            <button type="button" title="New conversation" aria-label="New conversation" onClick={reset}>
              <RotateCcw size={17} />
            </button>
          </header>
          <div className={styles.messages} ref={log} role="log">
            {displayed.map((message, index) =>
              message.role === "user" ? (
                <article key={index} className={styles.userMessage} dir="auto">
                  {message.content}
                </article>
              ) : (
                <article key={index} className={styles.assistantMessage}>
                  {avatar}
                  <div>
                    <div className={styles.sender}>
                      {name}
                      {message.demo && <small>Local demo</small>}
                      {canPlayVoice && (
                        <button type="button" title="Read aloud" onClick={() => utter(message.content)}>
                          <Volume2 size={14} />
                        </button>
                      )}
                    </div>
                    <div className={styles.bubble} dir="auto">
                      {message.content}
                    </div>
                    {trace(message.toolCalls ?? [])}
                  </div>
                </article>
              )
            )}
            {!isLoading && error && trace(toolCalls)}
            {isLoading && (
              <article className={styles.assistantMessage}>
                {avatar}
                <div>
                  {trace(toolCalls)}
                  {partial ? (
                    <div className={styles.bubble} dir="auto">
                      {partial}
                    </div>
                  ) : (
                    <div className={styles.loading}>
                      <Loader2 size={16} /> {progress}
                    </div>
                  )}
                </div>
              </article>
            )}
            {error && (
              <div role="alert" className={styles.error}>
                {error}
                <button type="button" title="Dismiss" onClick={() => setError(null)}>
                  <X size={16} />
                </button>
              </div>
            )}
            {canSuggest && prompts.length > 0 && (
              <div className={styles.prompts}>
                <h3>Try asking</h3>
                {prompts.map(({ text, source }) => {
                  const Icon =
                    source.slug === "flights"
                      ? Plane
                      : source.slug === "pizzeria"
                        ? Pizza
                        : source.slug === "clinic"
                          ? Stethoscope
                          : Headphones;
                  return (
                    <button type="button" key={text} onClick={() => void sendMessage(text, source)}>
                      <Icon size={17} />
                      <span>{text}</span>
                      <ArrowUpRight size={16} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <form className={styles.composer} onSubmit={onSubmit}>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={16000}
              aria-label={`Message ${name}`}
              placeholder={isListening ? "Listening…" : `Message ${name}…`}
              dir="auto"
              rows={2}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void sendMessage(draft);
                }
              }}
            />
            <div className={styles.actions}>
              <label className={styles.speed}>
                <AudioLines size={17} />
                <select
                  aria-label="Speech speed"
                  value={speed}
                  onChange={(event) => setSpeed(Number(event.target.value))}
                >
                  {Array.from(new Set([...SPEECH_SPEEDS, speed]))
                    .sort((a, b) => a - b)
                    .map((option) => (
                      <option key={option} value={option}>
                        {option}x
                      </option>
                    ))}
                </select>
                <ChevronDown size={14} />
              </label>
              {isSpeaking && (
                <button type="button" onClick={stopSpeaking} title="Stop speaking">
                  <Square size={15} />
                </button>
              )}
              <button
                className={styles.mic}
                type="button"
                onClick={toggleListening}
                aria-label={micLabel}
                disabled={!canListen || isLoading}
                title={micLabel}
              >
                {isListening ? (
                  <>
                    <MicOff size={20} />
                    <span ref={micDotRef} className={styles.micDot} />
                  </>
                ) : (
                  <Mic size={20} />
                )}
              </button>
              {isLoading ? (
                <button
                  className={styles.send}
                  type="button"
                  title="Stop response"
                  onClick={() => pending.current?.abort()}
                >
                  <Square size={16} fill="currentColor" />
                </button>
              ) : (
                <button className={styles.send} type="submit" disabled={!draft.trim()} title="Send message">
                  <ArrowUp size={21} strokeWidth={2.25} />
                </button>
              )}
            </div>
          </form>
        </aside>
      </div>
      <dialog ref={dialog} className={styles.dialog} aria-label="Settings">
        <header className={styles.panelHead}>
          <h2>
            <Settings size={18} />
            Settings
          </h2>
          <button type="button" title="Close settings" onClick={() => dialog.current?.close()}>
            <X size={20} />
          </button>
        </header>
        <div className={styles.settings}>
          {active ? (
            <p className={styles.settingsNote}>
              This scenario&apos;s persona, rules and dataset are configured on the server.{" "}
              <Link href={`/scenarios/${active.slug}`}>Edit the scenario</Link>.
            </p>
          ) : (
            <label>
              Persona
              <textarea
                maxLength={3800}
                value={persona}
                onChange={(event) => setPersona(event.target.value)}
                rows={3}
              />
            </label>
          )}
          <label>
            Model
            <input
              maxLength={128}
              value={model}
              placeholder="Server default"
              onChange={(event) => setModel(event.target.value)}
            />
          </label>
          <label>
            BYO LibertAI key
            <input
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              type="password"
              autoComplete="off"
            />
          </label>
          <label>
            Language
            <select
              value={language}
              onChange={(event) => {
                setLanguage(event.target.value);
                setVoiceUri("");
                setServerVoiceId("");
                setSpeaker(0);
              }}
            >
              {languages.map((tag) => {
                const label = languageLabel(tag);
                return (
                  <option key={tag} value={tag}>
                    {label === tag ? tag : `${label} (${tag})`}
                  </option>
                );
              })}
            </select>
            <small>Sets speech and dictation. Each scenario controls its own reply language.</small>
          </label>
          <label>
            Speech engine
            <select value={preferred} onChange={(event) => setEnginePreference(event.target.value as Engine)}>
              <option value="browser">Browser voices{canSpeak ? "" : " (unavailable)"}</option>
              <option value="server">Server voices (Piper)</option>
            </select>
            {preferred === "browser" && engine === "server" ? (
              <small>
                {canSpeak
                  ? `This browser has no ${languageLabel(language)} voice, so the server engine is used instead.`
                  : "This browser reports no voices, so the server engine is used instead."}
              </small>
            ) : preferred === "server" && engine === "browser" ? (
              <small>No Piper voice for this language. Using the browser if available.</small>
            ) : null}
          </label>
          <label>
            Voice
            <div className={styles.voicePicker}>
              {engine === "browser" ? (
                <select
                  value={selectedVoice?.voiceURI ?? ""}
                  onChange={(event) => setVoiceUri(event.target.value)}
                  disabled={browserVoicesForLanguage.length === 0}
                >
                  {browserVoicesForLanguage.length > 0 ? (
                    browserVoicesForLanguage.map((voice) => (
                      <option key={voice.voiceURI} value={voice.voiceURI}>
                        {voice.name} — {voice.lang}
                        {voice.localService ? "" : " (network)"}
                      </option>
                    ))
                  ) : (
                    <option value="">No voices detected</option>
                  )}
                </select>
              ) : (
                <select
                  value={selectedServerVoice?.id ?? ""}
                  onChange={(event) => {
                    setServerVoiceId(event.target.value);
                    setSpeaker(0);
                  }}
                  disabled={serverVoicesForLanguage.length === 0}
                >
                  {serverVoicesForLanguage.length > 0 ? (
                    serverVoicesForLanguage.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {voice.name} — {voice.quality}
                        {voice.speakers > 1 ? ` (${voice.speakers} speakers)` : ""}
                      </option>
                    ))
                  ) : (
                    <option value="">No server voices for this language</option>
                  )}
                </select>
              )}
              <button
                type="button"
                onClick={() => utter(voicePreviewText(language))}
                disabled={engine === "browser" ? !selectedVoice : !selectedServerVoice}
              >
                Preview
              </button>
            </div>
          </label>
          {engine === "server" && (selectedServerVoice?.speakers ?? 1) > 1 ? (
            <label>
              Speaker
              <select value={speaker} onChange={(event) => setSpeaker(Number(event.target.value))}>
                {Array.from({ length: selectedServerVoice?.speakers ?? 1 }, (_, index) => (
                  <option key={index} value={index}>
                    Speaker {index}
                  </option>
                ))}
              </select>
              <small>This voice bundles several speakers. Preview to find one you like.</small>
            </label>
          ) : null}
          <label>
            VRM avatar presets
            <div className={styles.avatarPresets}>
              {AVATAR_PRESETS.map((preset) => (
                <button
                  className={avatarUrl === preset.url ? styles.avatarPresetActive : styles.avatarPreset}
                  key={preset.url}
                  onClick={() => selectAvatarUrl(preset.url)}
                  type="button"
                >
                  <span
                    className={styles.avatarPresetImage}
                    style={{ backgroundImage: `url(${preset.thumbnail})` }}
                  />
                  <span>{preset.name}</span>
                  <small>{preset.license}</small>
                </button>
              ))}
            </div>
          </label>
          <label>
            Custom VRM URL
            <input
              value={avatarFileName || portrait ? "" : avatarUrl}
              onChange={(event) => selectAvatarUrl(event.target.value)}
              placeholder={avatarFileName ?? "Optional hosted .vrm URL"}
            />
          </label>
          <label>
            VRM file
            <input type="file" accept=".vrm,model/gltf-binary" onChange={onAvatarFileChange} />
          </label>
          <label>
            VRM gesture clip (.vrma)
            <input type="file" accept=".vrma" onChange={onGestureFileChange} />
            <small>
              {gestureFileName
                ? `Playing ${gestureFileName}. Clear it to return to the built-in motion.`
                : "Optional motion for VRM avatars. Built-in 3D humans use their own animation."}
            </small>
          </label>
          {gestureFileName ? (
            <button type="button" className={styles.avatarPreset} onClick={() => selectGestureUrl("")}>
              Clear gesture clip
            </button>
          ) : null}
        </div>
      </dialog>
    </main>
  );
}

function getSpeechRecognition() {
  if (typeof window === "undefined") {
    return null;
  }
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}
