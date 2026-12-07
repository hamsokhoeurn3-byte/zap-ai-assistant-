"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Calendar,
  CheckCircle2,
  Cpu,
  Database,
  FolderOpen,
  HardDrive,
  Home as HomeIcon,
  Layers,
  LoaderCircle,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  Power,
  Puzzle,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Store,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { AuthUser } from "@/components/AuthForm";
import JarvisHudShell from "@/components/JarvisHudShell";
import {
  cleanTextForSpeech,
  getSpeechRecognitionConstructor,
  pickJarvisVoice,
  playJarvisChime,
  shouldUseBrowserSpeechRecognition,
  startAudioRecordingCapture,
  type AudioCaptureController,
  type SpeechRecognitionLike,
} from "@/lib/voiceUtils";
import type { PluginItem } from "@/lib/plugins";

type JarvisOverview = {
  user: {
    id: number;
    name: string;
    login_id: string | null;
    role: string;
  };
  developer: {
    name: string;
    department: string;
    organization: string;
    project: string;
  };
  system: {
    model: string;
    geminiConfigured: boolean;
    mysqlConnected: boolean;
    healthScore: number;
    cpuPercent: number;
    cpuCores: number;
    memoryUsedPercent: number;
    memoryTotalGb: number;
    memoryFreeGb: number;
    osUptimeSeconds: number;
    processUptimeSeconds: number;
    platform: string;
  };
  summary: {
    totalPlugins: number;
    installedPlugins: number;
    connectedIntegrations: number;
    groupsCount: number;
    conversationsCount: number;
  };
  integrations: PluginItem[];
  recentConversations: Array<{
    id: number;
    title: string;
    updated_at: string;
  }>;
  recentLogs: Array<{
    id: number;
    pluginName: string;
    action: string;
    status: string;
    createdAt: string;
  }>;
};

type ConsoleState = "standby" | "listening" | "thinking" | "speaking";

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

function getIntegrationIcon(slug: string) {
  switch (slug) {
    case "gmail":
      return Mail;
    case "google-calendar":
      return Calendar;
    case "slack":
      return MessageSquare;
    case "airbnb":
      return HomeIcon;
    case "google-drive":
      return FolderOpen;
    default:
      return Puzzle;
  }
}

const WAVEFORM_HEIGHTS = [24, 48, 72, 38, 86, 60, 95, 52, 78, 36, 90, 64, 42, 82, 54, 70, 32, 62, 46, 28];

function JarvisDashboardBody({
  onOperationalChange,
}: {
  user: AuthUser;
  onOperationalChange: (ok: boolean) => void;
}) {
  const [overview, setOverview] = useState<JarvisOverview | null>(null);
  const [scanning, setScanning] = useState(true);
  const [scanMessage, setScanMessage] = useState("");

  const [commandInput, setCommandInput] = useState("");
  const [consoleState, setConsoleState] = useState<ConsoleState>("standby");
  const [lastPrompt, setLastPrompt] = useState("");
  const [lastReply, setLastReply] = useState(
    "J.A.R.V.I.S. Command Center online. All workplace diagnostics ready."
  );
  const [speakResponses, setSpeakResponses] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceName, setSelectedVoiceName] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [error, setError] = useState("");
  const activeConversationIdRef = useRef<number | null>(null);
  const consoleStateRef = useRef<ConsoleState>("standby");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCaptureRef = useRef<AudioCaptureController | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    consoleStateRef.current = consoleState;
  }, [consoleState]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices();
      setVoices(available);
      if (available.length > 0) {
        setSelectedVoiceName(
          (prev) => prev || pickJarvisVoice(available)?.name || available[0].name
        );
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const loadOverview = useCallback(
    async (manualScan = false) => {
      setScanning(true);
      if (manualScan) setScanMessage("");
      try {
        const res = await fetch("/api/jarvis/overview");
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Unable to load diagnostics.");
        const nextOverview = data as JarvisOverview;
        setOverview(nextOverview);
        onOperationalChange(
          Boolean(nextOverview.system.mysqlConnected) &&
            Boolean(nextOverview.system.geminiConfigured)
        );
        if (manualScan) {
          playJarvisChime("activate");
          setScanMessage("Diagnostics complete. Telemetry updated.");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load telemetry.");
      } finally {
        setScanning(false);
      }
    },
    [onOperationalChange]
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const speakOut = useCallback(
    (rawText: string) => {
      if (!speakResponses || typeof window === "undefined" || !("speechSynthesis" in window)) {
        setConsoleState("standby");
        return;
      }
      const spoken = cleanTextForSpeech(rawText);
      if (!spoken) {
        setConsoleState("standby");
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(spoken);
      const chosen =
        voices.find((v) => v.name === selectedVoiceName) ?? pickJarvisVoice(voices);
      if (chosen) utterance.voice = chosen;
      utterance.rate = 1;
      utterance.pitch = 0.96;

      setConsoleState("speaking");
      utterance.onend = () => setConsoleState("standby");
      utterance.onerror = () => setConsoleState("standby");
      window.speechSynthesis.speak(utterance);
    },
    [speakResponses, voices, selectedVoiceName]
  );

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const stopInlineRecognition = useCallback((cancelCapture = true) => {
    if (cancelCapture && audioCaptureRef.current) {
      audioCaptureRef.current.cancel();
      audioCaptureRef.current = null;
    }
    if (recognitionRef.current) {
      recognitionRef.current.onresult = null;
      recognitionRef.current.onerror = null;
      recognitionRef.current.onend = null;
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore already-stopped recognition
      }
      recognitionRef.current = null;
    }
    stopAudioMeter();
  }, [stopAudioMeter]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopInlineRecognition();
    };
  }, [stopInlineRecognition]);

  const startAudioMeter = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || consoleStateRef.current !== "listening") {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      micStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const buffer = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!mountedRef.current || consoleStateRef.current !== "listening") return;
        analyser.getByteFrequencyData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i++) sum += buffer[i];
        const avg = sum / buffer.length;
        setAudioLevel(Math.min(1, avg / 70));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Visual meter is optional; speech recognition still runs
    }
  }, []);

  function emergencyStop() {
    stopInlineRecognition();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setLiveTranscript("");
    setConsoleState("standby");
    setScanMessage("Voice output halted.");
  }

  const runJarvisCommand = useCallback(
    async (text: string, speakResult = true): Promise<string> => {
      const cleaned = text.trim();
      if (!cleaned) return "";

      stopInlineRecognition();
      setLiveTranscript("");
      setError("");
      setScanMessage("");
      setLastPrompt(cleaned);
      setConsoleState("thinking");
      playJarvisChime("sent");

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: [{ role: "user", text: cleaned }],
            voiceMode: true,
            conversationId: activeConversationIdRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Command execution failed.");

        if (typeof data.conversationId === "number") {
          activeConversationIdRef.current = data.conversationId;
        }

        const reply = String(data.reply || "");
        setLastReply(reply);
        void loadOverview(false);

        if (speakResult) {
          speakOut(reply);
        } else {
          setConsoleState("standby");
        }
        return reply;
      } catch (err) {
        playJarvisChime("error");
        setConsoleState("standby");
        const message = err instanceof Error ? err.message : "Command failed.";
        setError(message);
        throw err;
      }
    },
    [loadOverview, speakOut, stopInlineRecognition]
  );

  const startRecordedVoiceFallback = useCallback(async () => {
    setError("");
    setScanMessage("");
    setLiveTranscript("Listening… speak now (tap Stop when finished, or pause briefly)");
    setConsoleState("listening");
    consoleStateRef.current = "listening";
    playJarvisChime("activate");

    const controller = await startAudioRecordingCapture({
      onLevel: (level) => {
        if (mountedRef.current) setAudioLevel(level);
      },
      onTranscribing: () => {
        if (!mountedRef.current) return;
        audioCaptureRef.current = null;
        setConsoleState("thinking");
        setLiveTranscript("Transcribing your voice…");
      },
      onTranscript: (text) => {
        if (!mountedRef.current) return;
        audioCaptureRef.current = null;
        void runJarvisCommand(text, speakResponses).catch(() => {});
      },
      onEmpty: () => {
        if (!mountedRef.current) return;
        audioCaptureRef.current = null;
        setLiveTranscript("");
        setConsoleState("standby");
        setScanMessage("No speech detected. Please tap and speak again.");
      },
      onError: (msg) => {
        if (!mountedRef.current) return;
        audioCaptureRef.current = null;
        setLiveTranscript("");
        setConsoleState("standby");
        setError(msg);
      },
    });

    if (controller) {
      if (!mountedRef.current || consoleStateRef.current !== "listening") {
        controller.cancel();
        return;
      }
      audioCaptureRef.current = controller;
    }
  }, [runJarvisCommand, speakResponses]);

  const toggleInlineVoice = useCallback(() => {
    if (consoleStateRef.current === "listening") {
      if (audioCaptureRef.current) {
        audioCaptureRef.current.stopAndTranscribe();
        return;
      }
      stopInlineRecognition();
      setLiveTranscript("");
      setConsoleState("standby");
      return;
    }

    if (consoleStateRef.current === "thinking") return;

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    stopInlineRecognition();

    if (!shouldUseBrowserSpeechRecognition()) {
      void startRecordedVoiceFallback();
      return;
    }

    const Recognition = getSpeechRecognitionConstructor();
    if (!Recognition) {
      void startRecordedVoiceFallback();
      return;
    }

    setError("");
    setScanMessage("");
    setLiveTranscript("");
    setConsoleState("listening");
    consoleStateRef.current = "listening";
    playJarvisChime("activate");
    void startAudioMeter();

    const recognition = new Recognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    recognitionRef.current = recognition;

    let finalText = "";
    let latestInterim = "";
    let submitted = false;

    recognition.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const piece = res[0]?.transcript ?? "";
        if (res.isFinal) {
          finalText += `${piece} `;
        } else {
          interim += piece;
        }
      }
      latestInterim = interim;
      const combined = `${finalText}${interim}`.trim();
      if (mountedRef.current) setLiveTranscript(combined);

      if (finalText.trim() && !submitted) {
        submitted = true;
        stopInlineRecognition();
        void runJarvisCommand(finalText.trim(), speakResponses).catch(() => {});
      }
    };

    recognition.onerror = (event) => {
      if (!mountedRef.current || submitted) return;
      if (event.error === "network" || event.error === "service-not-allowed") {
        submitted = true;
        stopInlineRecognition();
        void startRecordedVoiceFallback();
        return;
      }
      if (event.error === "no-speech") {
        setConsoleState("standby");
        setLiveTranscript("");
        stopAudioMeter();
        return;
      }
      if (event.error === "not-allowed") {
        setError("Microphone access denied. Please allow microphone permission or type a command below.");
      } else if (event.error !== "aborted") {
        setError(`Voice error: ${event.error}. You can type your command below.`);
      }
      setConsoleState("standby");
      setLiveTranscript("");
      stopAudioMeter();
    };

    recognition.onend = () => {
      if (!mountedRef.current || submitted) return;
      const fallback = `${finalText}${latestInterim}`.trim();
      if (fallback) {
        submitted = true;
        stopInlineRecognition();
        void runJarvisCommand(fallback, speakResponses).catch(() => {});
      } else {
        setConsoleState("standby");
        setLiveTranscript("");
        stopAudioMeter();
      }
    };

    try {
      recognition.start();
    } catch {
      void startRecordedVoiceFallback();
    }
  }, [
    runJarvisCommand,
    speakResponses,
    startAudioMeter,
    startRecordedVoiceFallback,
    stopAudioMeter,
    stopInlineRecognition,
  ]);

  async function handleCommandSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = commandInput.trim();
    if (!text || consoleState === "thinking") return;
    setCommandInput("");
    await runJarvisCommand(text, speakResponses).catch(() => {});
  }

  const healthScore = overview?.system.healthScore ?? 96;
  const ringCircumference = 2 * Math.PI * 36;
  const ringOffset = ringCircumference - (healthScore / 100) * ringCircumference;

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-4 p-3 sm:p-4 md:p-6">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300"
        >
          {error}
        </div>
      )}
      {scanMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 py-2.5 text-xs text-cyan-800 dark:text-cyan-200"
        >
          <CheckCircle2 size={15} />
          <span>{scanMessage}</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-12">
        {/* LEFT COLUMN */}
        <div className="order-2 space-y-4 lg:order-1 lg:col-span-3">
          {/* System Overview */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-cyan-500/25 dark:bg-[#081226]/90 dark:shadow-[0_0_24px_rgba(6,182,212,0.08)]">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-300">
                System Overview
              </h2>
              <button
                type="button"
                onClick={() => void loadOverview(true)}
                disabled={scanning}
                aria-label="Refresh telemetry"
                className="text-slate-400 hover:text-cyan-500"
              >
                <RefreshCw size={13} className={scanning ? "animate-spin" : ""} />
              </button>
            </div>

            <div className="flex items-center gap-4">
              <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
                <svg className="h-24 w-24 -rotate-90" viewBox="0 0 88 88">
                  <circle
                    cx="44"
                    cy="44"
                    r="36"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="7"
                    className="text-slate-200 dark:text-cyan-950"
                  />
                  <circle
                    cx="44"
                    cy="44"
                    r="36"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="7"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    strokeLinecap="round"
                    className="text-cyan-500 transition-all duration-500"
                  />
                </svg>
                <div className="absolute text-center">
                  <div className="text-lg font-bold leading-none">{healthScore}%</div>
                  <div className="mt-1 text-[9px] uppercase tracking-wider text-slate-500 dark:text-cyan-400">
                    Health
                  </div>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-2 text-xs">
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">CPU Load</span>
                    <span className="font-semibold text-cyan-700 dark:text-cyan-300">
                      {overview?.system.cpuPercent ?? 0}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-cyan-500"
                      style={{ width: `${overview?.system.cpuPercent ?? 0}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">Memory</span>
                    <span className="font-semibold text-blue-600 dark:text-blue-300">
                      {overview?.system.memoryUsedPercent ?? 0}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-blue-500"
                      style={{ width: `${overview?.system.memoryUsedPercent ?? 0}%` }}
                    />
                  </div>
                </div>

                <div className="flex justify-between pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Uptime</span>
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {overview ? formatUptime(overview.system.osUptimeSeconds) : "--"}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Connected Apps / Integrations */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-cyan-500/25 dark:bg-[#081226]/90">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-300">
                Integrations
              </h2>
              <Link
                href="/plugins"
                className="text-[11px] font-medium text-blue-600 hover:underline dark:text-cyan-400"
              >
                {overview?.summary.connectedIntegrations ?? 0}/
                {overview?.summary.totalPlugins ?? 5} Online
              </Link>
            </div>

            <div className="space-y-2">
              {(overview?.integrations || []).map((item) => {
                const Icon = getIntegrationIcon(item.slug);
                const isOnline = item.connection_status === "connected";
                const isComingSoon = item.plugin_status === "coming_soon";
                return (
                  <Link
                    key={item.id}
                    href={item.slug === "gmail" ? "/gmail" : "/plugins"}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs transition hover:border-cyan-500/40 dark:border-white/5 dark:bg-[#0d1930]/80"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon size={14} className="shrink-0 text-cyan-600 dark:text-cyan-300" />
                      <span className="truncate font-medium">{item.name}</span>
                    </span>
                    <span
                      className={`flex items-center gap-1.5 text-[11px] font-medium ${
                        isOnline
                          ? "text-emerald-600 dark:text-emerald-400"
                          : isComingSoon
                          ? "text-amber-600 dark:text-amber-300"
                          : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isOnline
                            ? "bg-emerald-500"
                            : isComingSoon
                            ? "bg-amber-500"
                            : "bg-slate-400"
                        }`}
                      />
                      {isOnline ? "Online" : isComingSoon ? "Soon" : "Offline"}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* Recent Conversations */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-cyan-500/25 dark:bg-[#081226]/90">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-300">
                Recent Chats
              </h2>
              <Link
                href="/chat"
                className="text-[11px] font-medium text-blue-600 hover:underline dark:text-cyan-400"
              >
                Open Chat
              </Link>
            </div>
            {!overview || overview.recentConversations.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No saved AI conversations yet. Send a command in the core console!
              </p>
            ) : (
              <div className="space-y-1.5">
                {overview.recentConversations.map((c) => (
                  <Link
                    key={c.id}
                    href={`/chat?c=${c.id}`}
                    className="block truncate rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-700 transition hover:border-cyan-500/40 hover:text-cyan-700 dark:border-white/5 dark:bg-[#0d1930]/80 dark:text-slate-200 dark:hover:text-cyan-200"
                    title={c.title}
                  >
                    {c.title}
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* CENTER COLUMN — J.A.R.V.I.S. AI CORE HERO */}
        <div className="order-1 space-y-4 lg:order-2 lg:col-span-6">
          <section className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-cyan-500/30 dark:bg-gradient-to-b dark:from-[#08152d] dark:to-[#060e1f] dark:shadow-[0_0_45px_rgba(34,211,238,0.12)]">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <div className="text-xs font-bold uppercase tracking-[0.22em] text-cyan-700 dark:text-cyan-300">
                  ZAP MARK I · SYSTEM DIAGNOSTICS
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {overview?.system.platform || "Windows / Next.js"}
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                {consoleState.toUpperCase()}
              </span>
            </div>

            <div className="grid items-center gap-6 md:grid-cols-12">
              <div className="space-y-2.5 text-xs md:col-span-5">
                <div className="flex items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 dark:border-white/5 dark:bg-white/[0.03]">
                  <Sparkles size={15} className="shrink-0 text-cyan-600 dark:text-cyan-400" />
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      AI Model
                    </div>
                    <div className="truncate font-semibold">
                      {overview?.system.model || "gemini-3.5-flash-lite"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 dark:border-white/5 dark:bg-white/[0.03]">
                  <Database size={15} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      MySQL Database
                    </div>
                    <div className="font-semibold">
                      {overview?.system.mysqlConnected ? "zap_ai · Connected" : "Disconnected"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 dark:border-white/5 dark:bg-white/[0.03]">
                  <Cpu size={15} className="shrink-0 text-blue-600 dark:text-blue-400" />
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Hardware
                    </div>
                    <div className="font-semibold">
                      {overview?.system.cpuCores ?? "-"} Cores · {overview?.system.memoryTotalGb ?? "-"} GB RAM
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 dark:border-white/5 dark:bg-white/[0.03]">
                  <HardDrive size={15} className="shrink-0 text-indigo-600 dark:text-indigo-400" />
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Workspace
                    </div>
                    <div className="font-semibold">
                      {overview?.summary.groupsCount ?? 0} Groups · {overview?.summary.installedPlugins ?? 0} Plugins
                    </div>
                  </div>
                </div>
              </div>

              {/* Holographic J.A.R.V.I.S. AI Core Orb */}
              <div className="flex flex-col items-center justify-center py-2 md:col-span-7">
                <button
                  type="button"
                  onClick={toggleInlineVoice}
                  disabled={consoleState === "thinking"}
                  aria-label={
                    consoleState === "listening"
                      ? "Stop listening for voice command"
                      : "Start inline J.A.R.V.I.S. voice command"
                  }
                  className="group relative flex h-48 w-48 items-center justify-center rounded-full focus:outline-none disabled:cursor-wait sm:h-60 sm:w-60"
                >
                  <span
                    className={`absolute inset-0 rounded-full border-2 border-dashed transition ${
                      consoleState === "listening"
                        ? "animate-spin border-cyan-400 shadow-[0_0_65px_rgba(34,211,238,0.55)]"
                        : consoleState === "speaking"
                        ? "animate-spin border-emerald-400 shadow-[0_0_60px_rgba(16,185,129,0.4)]"
                        : consoleState === "thinking"
                        ? "animate-spin border-blue-400 shadow-[0_0_45px_rgba(59,130,246,0.35)]"
                        : "border-cyan-500/40 group-hover:border-cyan-400 dark:shadow-[0_0_40px_rgba(34,211,238,0.2)]"
                    }`}
                  />
                  <span className="absolute inset-4 rounded-full border border-amber-400/35 dark:border-amber-300/40" />
                  <span
                    className={`absolute inset-7 rounded-full border-2 transition ${
                      consoleState === "listening" || consoleState === "speaking"
                        ? "animate-pulse border-cyan-300 bg-cyan-500/15"
                        : "border-cyan-500/60 bg-cyan-500/10"
                    }`}
                  />
                  <span className="relative flex h-32 w-32 flex-col items-center justify-center rounded-full border border-cyan-400/50 bg-gradient-to-b from-cyan-500/20 to-blue-600/25 shadow-[inset_0_0_30px_rgba(34,211,238,0.35)] sm:h-36 sm:w-36">
                    <span className="text-lg font-black tracking-[0.22em] text-cyan-700 sm:text-xl dark:text-cyan-100">
                      JARVIS
                    </span>
                    <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.25em] text-cyan-600 dark:text-cyan-300">
                      {consoleState === "listening"
                        ? "LISTENING"
                        : consoleState === "thinking"
                        ? "THINKING"
                        : consoleState === "speaking"
                        ? "SPEAKING"
                        : "AI CORE"}
                    </span>
                    <span
                      className={`mt-2 rounded-full border px-2.5 py-0.5 text-[9px] font-medium uppercase ${
                        consoleState === "listening"
                          ? "border-red-400/50 bg-red-500/20 text-red-700 dark:text-red-200"
                          : "border-cyan-400/30 bg-cyan-500/15 text-cyan-700 dark:text-cyan-200"
                      }`}
                    >
                      {consoleState === "listening" ? "Tap to Stop" : "Tap for Voice"}
                    </span>
                  </span>
                </button>
              </div>
            </div>
          </section>

          {/* J.A.R.V.I.S. Console & Waveform */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-cyan-500/25 dark:bg-[#081226]/95">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-300">
                <Activity size={15} />
                <span>J.A.R.V.I.S. AI CONSOLE</span>
              </div>
              <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider sm:gap-1.5">
                {(["standby", "listening", "thinking", "speaking"] as const).map((state) => (
                  <span
                    key={state}
                    className={`rounded-md px-2 py-0.5 ${
                      consoleState === state
                        ? "bg-cyan-500/20 text-cyan-700 ring-1 ring-cyan-500/40 dark:text-cyan-200"
                        : "text-slate-400 dark:text-slate-500"
                    }`}
                  >
                    {state}
                  </span>
                ))}
              </div>
            </div>

            <div className="mb-4 flex h-12 items-center justify-center gap-1 rounded-xl border border-slate-100 bg-slate-50 px-2.5 sm:gap-1.5 sm:px-4 dark:border-cyan-500/15 dark:bg-[#050c1b]">
              {WAVEFORM_HEIGHTS.map((height, idx) => (
                <span
                  key={idx}
                  style={{
                    height:
                      consoleState === "listening"
                        ? `${Math.max(24, Math.min(98, height * (0.45 + audioLevel * 0.9)))}%`
                        : consoleState === "speaking"
                        ? `${height}%`
                        : consoleState === "thinking"
                        ? `${Math.max(25, (height * 60) / 100)}%`
                        : "20%",
                  }}
                  className={`w-1 rounded-full transition-all duration-150 sm:w-1.5 ${
                    consoleState === "listening" || consoleState === "speaking"
                      ? "animate-pulse bg-cyan-400 shadow-[0_0_8px_#22d3ee]"
                      : consoleState === "thinking"
                      ? "animate-pulse bg-blue-400"
                      : "bg-slate-300 dark:bg-cyan-900"
                  }`}
                />
              ))}
            </div>

            <div className="mb-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-6 dark:border-white/10 dark:bg-[#0b1730]">
              {consoleState === "listening" && (
                <div className="text-cyan-700 dark:text-cyan-300">
                  <span className="font-semibold uppercase tracking-wider">Listening: </span>
                  {liveTranscript ? `"${liveTranscript}"` : "Speak now…"}
                </div>
              )}
              {lastPrompt && consoleState !== "listening" && (
                <div className="text-cyan-700 dark:text-cyan-300">
                  <span className="font-semibold uppercase tracking-wider">You: </span>
                  {lastPrompt}
                </div>
              )}
              <div className="text-slate-800 dark:text-slate-100">
                <span className="font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  J.A.R.V.I.S.:{" "}
                </span>
                {lastReply}
              </div>
            </div>

            <form
              onSubmit={handleCommandSubmit}
              className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-2 sm:flex-row sm:items-center dark:border-cyan-500/25 dark:bg-[#0d1930]"
            >
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder="Command or ask J.A.R.V.I.S.…"
                disabled={consoleState === "thinking"}
                className="h-10 w-full min-w-0 bg-transparent px-3 text-sm outline-none placeholder:text-slate-400 sm:flex-1 sm:text-xs dark:placeholder:text-slate-500"
              />
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <button
                  type="button"
                  onClick={toggleInlineVoice}
                  disabled={consoleState === "thinking"}
                  className={`flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition disabled:opacity-45 sm:flex-none ${
                    consoleState === "listening"
                      ? "border-red-500/45 bg-red-500/15 text-red-700 hover:bg-red-500/25 dark:text-red-200"
                      : "border-cyan-500/35 bg-cyan-500/15 text-cyan-800 hover:bg-cyan-500/25 dark:text-cyan-200"
                  }`}
                >
                  {consoleState === "listening" ? <MicOff size={14} /> : <Mic size={14} />}
                  <span>{consoleState === "listening" ? "Stop" : "Talk"}</span>
                </button>
                <button
                  type="submit"
                  disabled={consoleState === "thinking" || !commandInput.trim()}
                  className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-45 sm:flex-none"
                >
                  {consoleState === "thinking" ? (
                    <LoaderCircle size={14} className="animate-spin" />
                  ) : (
                    <Send size={14} />
                  )}
                  <span>Execute</span>
                </button>
              </div>
            </form>
          </section>
        </div>

        {/* RIGHT COLUMN */}
        <div className="order-3 space-y-4 lg:col-span-3">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-cyan-500/25 dark:bg-[#081226]/90">
            <h2 className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-300">
              Quick Actions
            </h2>
            <div className="space-y-2 text-xs">
              <button
                type="button"
                onClick={toggleInlineVoice}
                disabled={consoleState === "thinking"}
                className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 font-semibold transition disabled:opacity-45 ${
                  consoleState === "listening"
                    ? "border-red-500/45 bg-red-500/15 text-red-700 hover:bg-red-500/25 dark:text-red-200"
                    : "border-cyan-500/30 bg-cyan-500/10 text-cyan-800 hover:bg-cyan-500/20 dark:text-cyan-200"
                }`}
              >
                {consoleState === "listening" ? <MicOff size={15} /> : <Mic size={15} />}
                <span>
                  {consoleState === "listening" ? "STOP VOICE LISTENING" : "VOICE COMMAND MODE"}
                </span>
              </button>
              <Link
                href="/chat"
                className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-medium text-slate-700 transition hover:border-cyan-500/40 dark:border-white/10 dark:bg-[#0d1930] dark:text-slate-200"
              >
                <Bot size={15} className="text-blue-500" />
                <span>OPEN AI WORKSPACE</span>
              </Link>
              <Link
                href="/gmail"
                className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-medium text-slate-700 transition hover:border-cyan-500/40 dark:border-white/10 dark:bg-[#0d1930] dark:text-slate-200"
              >
                <Mail size={15} className="text-rose-500" />
                <span>OPEN GMAIL</span>
              </Link>
              <Link
                href="/plugins"
                className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-medium text-slate-700 transition hover:border-cyan-500/40 dark:border-white/10 dark:bg-[#0d1930] dark:text-slate-200"
              >
                <Store size={15} className="text-indigo-500" />
                <span>PLUGIN MARKETPLACE</span>
              </Link>
              <button
                type="button"
                onClick={() => void loadOverview(true)}
                disabled={scanning}
                className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 font-medium text-slate-700 transition hover:border-cyan-500/40 disabled:opacity-50 dark:border-white/10 dark:bg-[#0d1930] dark:text-slate-200"
              >
                <RefreshCw
                  size={15}
                  className={scanning ? "animate-spin text-cyan-400" : "text-cyan-500"}
                />
                <span>RUN SYSTEM SCAN</span>
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-cyan-500/25 dark:bg-[#081226]/90">
            <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-300">
              <ShieldCheck size={14} />
              <span>System Architect</span>
            </div>
            <div className="space-y-1 text-xs">
              <div className="font-semibold text-slate-900 dark:text-white">
                {overview?.developer.name || "Sokhoeurn Ham"}
              </div>
              <div className="text-slate-600 dark:text-slate-300">
                {overview?.developer.department || "Property Setup and IT Department"}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {overview?.developer.organization || "ZAP ZEAL ASPIRATION PARTNER ASIA CO., LTD."}
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-cyan-500/25 dark:bg-[#081226]/90">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-300">
                Plugin Activity
              </h2>
              <Link
                href="/my-plugins"
                className="flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-cyan-400"
              >
                <Layers size={12} />
                Manage
              </Link>
            </div>
            {!overview || overview.recentLogs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No recent plugin activity logged yet.
              </p>
            ) : (
              <div className="space-y-1.5 text-[11px]">
                {overview.recentLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-1.5 dark:border-white/5 dark:bg-[#0d1930]/80"
                  >
                    <span className="truncate font-medium">
                      {log.pluginName} · {log.action}
                    </span>
                    <span
                      className={`ml-2 shrink-0 uppercase ${
                        log.status === "success"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : log.status === "failed"
                          ? "text-red-600 dark:text-red-400"
                          : "text-amber-600 dark:text-amber-300"
                      }`}
                    >
                      {log.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-red-500/25 dark:bg-[#081226]/90">
            <div className="mb-3 space-y-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  if (speakResponses && typeof window !== "undefined" && "speechSynthesis" in window) {
                    window.speechSynthesis.cancel();
                    setConsoleState("standby");
                  }
                  setSpeakResponses((prev) => !prev);
                }}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium dark:border-white/10 dark:bg-[#0d1930]"
              >
                <span className="flex items-center gap-2">
                  {speakResponses ? (
                    <Volume2 size={14} className="text-cyan-500" />
                  ) : (
                    <VolumeX size={14} />
                  )}
                  <span>Speak responses</span>
                </span>
                <span className="text-[10px] font-bold uppercase text-cyan-600 dark:text-cyan-300">
                  {speakResponses ? "ON" : "OFF"}
                </span>
              </button>

              {voices.length > 0 && (
                <select
                  aria-label="Select J.A.R.V.I.S. voice"
                  value={selectedVoiceName}
                  onChange={(e) => setSelectedVoiceName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none dark:border-white/10 dark:bg-[#0d1930] dark:text-slate-200"
                >
                  {voices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <button
              type="button"
              onClick={emergencyStop}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-600 px-3 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow-sm transition hover:bg-red-500"
            >
              <Power size={15} />
              <span>STOP VOICE / RESET</span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function JarvisDashboard() {
  const [operational, setOperational] = useState<boolean | undefined>(undefined);

  return (
    <JarvisHudShell
      activeTab="command-center"
      systemOperational={operational}
      onBeforeLogout={() => {
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
        }
      }}
    >
      {(user) => (
        <JarvisDashboardBody user={user} onOperationalChange={setOperational} />
      )}
    </JarvisHudShell>
  );
}
