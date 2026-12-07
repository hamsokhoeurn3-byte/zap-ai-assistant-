"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Volume2, X, RefreshCw, Send } from "lucide-react";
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

type JarvisStatus = "idle" | "listening" | "thinking" | "speaking";

interface JarvisVoiceModalProps {
  onClose: () => void;
  onVoiceTurn: (spokenText: string) => Promise<string>;
}

export default function JarvisVoiceModal({ onClose, onVoiceTurn }: JarvisVoiceModalProps) {
  const [status, setStatus] = useState<JarvisStatus>("idle");
  const [transcript, setTranscript] = useState("");
  const [replyText, setReplyText] = useState("J.A.R.V.I.S. online. How may I assist you?");
  const [error, setError] = useState("");
  const [handsFree, setHandsFree] = useState(true);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceName, setSelectedVoiceName] = useState("");
  const [speechRate, setSpeechRate] = useState(1);
  const [audioLevel, setAudioLevel] = useState(0);
  const [typedInput, setTypedInput] = useState("");

  const mountedRef = useRef(true);
  const statusRef = useRef<JarvisStatus>("idle");
  const handsFreeRef = useRef(handsFree);
  const lastInputWasVoiceRef = useRef(true);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioCaptureRef = useRef<AudioCaptureController | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const startListeningRef = useRef<() => void>(() => {});

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    handsFreeRef.current = handsFree;
  }, [handsFree]);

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

  const stopRecognition = useCallback((cancelCapture = true) => {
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

  const startAudioMeter = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current || statusRef.current !== "listening") {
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
        if (!mountedRef.current || statusRef.current !== "listening") return;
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

  const speakText = useCallback(
    (rawText: string) => {
      const spoken = cleanTextForSpeech(rawText);
      if (!spoken || typeof window === "undefined" || !("speechSynthesis" in window)) {
        if (mountedRef.current) setStatus("idle");
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(spoken);
      const chosenVoice =
        voices.find((v) => v.name === selectedVoiceName) ?? pickJarvisVoice(voices);
      if (chosenVoice) utterance.voice = chosenVoice;
      utterance.rate = speechRate;
      utterance.pitch = 0.94;

      setStatus("speaking");
      utterance.onend = () => {
        if (!mountedRef.current) return;
        if (handsFreeRef.current && lastInputWasVoiceRef.current) {
          startListeningRef.current();
        } else {
          setStatus("idle");
        }
      };
      utterance.onerror = () => {
        if (!mountedRef.current) return;
        setStatus("idle");
      };

      window.speechSynthesis.speak(utterance);
    },
    [voices, selectedVoiceName, speechRate]
  );

  const handleTranscript = useCallback(
    async (spokenText: string, fromVoice = true) => {
      const cleaned = spokenText.trim();
      if (!cleaned) {
        if (mountedRef.current) setStatus("idle");
        return;
      }

      lastInputWasVoiceRef.current = fromVoice;
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      stopRecognition();
      playJarvisChime("sent");
      setTranscript(cleaned);
      setError("");
      setStatus("thinking");

      try {
        const reply = await onVoiceTurn(cleaned);
        if (!mountedRef.current) return;
        setReplyText(reply);
        speakText(reply);
      } catch (err) {
        if (!mountedRef.current) return;
        playJarvisChime("error");
        setError(err instanceof Error ? err.message : "Voice request failed.");
        setStatus("idle");
      }
    },
    [onVoiceTurn, speakText, stopRecognition]
  );

  const startRecordedVoiceFallback = useCallback(async () => {
    setError("");
    setTranscript("Listening… tap the orb when done, or pause briefly");
    setStatus("listening");

    const controller = await startAudioRecordingCapture({
      onLevel: (level) => {
        if (mountedRef.current) setAudioLevel(level);
      },
      onTranscribing: () => {
        if (!mountedRef.current) return;
        audioCaptureRef.current = null;
        setStatus("thinking");
        setTranscript("Transcribing voice…");
      },
      onTranscript: (text) => {
        if (!mountedRef.current) return;
        audioCaptureRef.current = null;
        void handleTranscript(text, true);
      },
      onEmpty: () => {
        if (!mountedRef.current) return;
        audioCaptureRef.current = null;
        setTranscript("");
        setStatus("idle");
      },
      onError: (msg) => {
        if (!mountedRef.current) return;
        audioCaptureRef.current = null;
        setTranscript("");
        setStatus("idle");
        setError(msg);
      },
    });

    if (controller) {
      if (!mountedRef.current || statusRef.current !== "listening") {
        controller.cancel();
        return;
      }
      audioCaptureRef.current = controller;
    }
  }, [handleTranscript]);

  const startListening = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    stopRecognition();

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
    setTranscript("");
    setStatus("listening");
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
      if (mountedRef.current) setTranscript(combined);

      if (finalText.trim() && !submitted) {
        submitted = true;
        void handleTranscript(finalText.trim());
      }
    };

    recognition.onerror = (event) => {
      if (!mountedRef.current || submitted) return;
      if (event.error === "network" || event.error === "service-not-allowed") {
        submitted = true;
        stopRecognition();
        void startRecordedVoiceFallback();
        return;
      }
      if (event.error === "no-speech") {
        setStatus("idle");
        return;
      }
      if (event.error === "not-allowed") {
        setError("Microphone access denied. Please allow microphone permission or type below.");
      } else if (event.error !== "aborted") {
        setError(`Microphone error: ${event.error}. You can still type below.`);
      }
      setStatus("idle");
      stopAudioMeter();
    };

    recognition.onend = () => {
      if (!mountedRef.current || submitted) return;
      const fallback = `${finalText}${latestInterim}`.trim();
      if (fallback) {
        submitted = true;
        void handleTranscript(fallback);
      } else {
        setStatus("idle");
        stopAudioMeter();
      }
    };

    try {
      recognition.start();
    } catch {
      void startRecordedVoiceFallback();
    }
  }, [handleTranscript, startAudioMeter, startRecordedVoiceFallback, stopAudioMeter, stopRecognition]);

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices();
      setVoices(available);
      if (available.length > 0) {
        setSelectedVoiceName((prev) => prev || pickJarvisVoice(available)?.name || available[0].name);
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    playJarvisChime("activate");
    const timer = setTimeout(() => {
      if (mountedRef.current) startListeningRef.current();
    }, 200);

    return () => {
      mountedRef.current = false;
      clearTimeout(timer);
      stopRecognition();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopRecognition]);

  function handleCoreClick() {
    if (status === "speaking") {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      startListening();
      return;
    }
    if (status === "listening") {
      if (audioCaptureRef.current) {
        audioCaptureRef.current.stopAndTranscribe();
        return;
      }
      stopRecognition();
      setStatus("idle");
      return;
    }
    if (status === "idle") {
      playJarvisChime("activate");
      startListening();
    }
  }

  function handleTypedSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text || status === "thinking") return;
    setTypedInput("");
    void handleTranscript(text, false);
  }

  const orbScale =
    status === "listening"
      ? 1 + audioLevel * 0.22
      : status === "speaking"
      ? 1.08
      : 1;

  const statusLabel =
    status === "listening"
      ? "Listening… Speak now"
      : status === "thinking"
      ? "Processing request…"
      : status === "speaking"
      ? "J.A.R.V.I.S. speaking (tap core to interrupt)"
      : "Standby — tap core to speak";

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-slate-50/95 px-5 py-7 text-slate-900 backdrop-blur-md dark:bg-[#060b18]/95 dark:text-slate-100">
      <div className="flex w-full max-w-2xl items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-cyan-500 shadow-[0_0_12px_#22d3ee] dark:bg-cyan-400" />
          <span className="text-xs font-semibold uppercase tracking-[0.25em] text-cyan-700 dark:text-cyan-300">
            ZAP J.A.R.V.I.S. Voice Core
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close voice mode"
          className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex w-full max-w-xl flex-col items-center text-center">
        <button
          type="button"
          onClick={handleCoreClick}
          aria-label={statusLabel}
          className="group relative flex h-56 w-56 items-center justify-center rounded-full focus:outline-none"
        >
          <span
            style={{ transform: `scale(${orbScale + 0.14})` }}
            className={`absolute inset-0 rounded-full border transition-transform duration-150 ${
              status === "listening"
                ? "border-cyan-500/50 shadow-[0_0_55px_rgba(34,211,238,0.28)] dark:border-cyan-400/40"
                : status === "speaking"
                ? "animate-pulse border-blue-500/50 shadow-[0_0_65px_rgba(59,130,246,0.38)] dark:border-blue-400/50"
                : status === "thinking"
                ? "animate-spin border-dashed border-cyan-500/60 dark:border-cyan-300/60"
                : "border-slate-300 dark:border-white/15"
            }`}
          />
          <span
            style={{ transform: `scale(${orbScale})` }}
            className={`absolute inset-5 rounded-full border-2 transition-transform duration-100 ${
              status === "listening"
                ? "border-cyan-500/70 bg-cyan-500/10 dark:border-cyan-300/70"
                : status === "speaking"
                ? "border-blue-500/80 bg-blue-500/15 dark:border-blue-400/80"
                : status === "thinking"
                ? "border-indigo-500/70 bg-indigo-500/10 dark:border-indigo-400/70"
                : "border-slate-300 bg-slate-200/50 dark:border-slate-500/30 dark:bg-white/[0.03]"
            }`}
          />
          <span
            className={`relative flex h-28 w-28 items-center justify-center rounded-full border transition ${
              status === "listening"
                ? "border-cyan-500 bg-cyan-500/15 text-cyan-700 dark:border-cyan-300 dark:bg-cyan-500/20 dark:text-cyan-200"
                : status === "speaking"
                ? "border-blue-500 bg-blue-500/20 text-blue-700 dark:border-blue-300 dark:bg-blue-600/30 dark:text-blue-100"
                : status === "thinking"
                ? "border-indigo-500 bg-indigo-500/15 text-indigo-700 dark:border-indigo-300 dark:bg-indigo-500/20 dark:text-indigo-200"
                : "border-slate-300 bg-white text-slate-600 group-hover:border-cyan-500/60 dark:border-white/20 dark:bg-[#10182b] dark:text-slate-300 dark:group-hover:border-cyan-400/50"
            }`}
          >
            {status === "thinking" ? (
              <RefreshCw size={34} className="animate-spin" />
            ) : status === "speaking" ? (
              <Volume2 size={36} className="animate-pulse" />
            ) : status === "listening" ? (
              <Mic size={36} />
            ) : (
              <MicOff size={32} />
            )}
          </span>
        </button>

        <div className="mt-5 text-xs font-medium uppercase tracking-[0.2em] text-cyan-700 dark:text-cyan-300/90">
          {statusLabel}
        </div>

        <div className="mt-5 min-h-[76px] w-full rounded-2xl border border-slate-200 bg-white px-5 py-4 text-left shadow-sm dark:border-white/10 dark:bg-[#0d1529]/90">
          {transcript && (
            <div className="mb-2 text-xs text-cyan-700 dark:text-cyan-200/90">
              <span className="font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">You: </span>
              {transcript}
            </div>
          )}
          <div className="text-sm leading-6 text-slate-800 dark:text-slate-200">
            <span className="font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">J.A.R.V.I.S.: </span>
            {replyText}
          </div>
        </div>

        {error && (
          <div role="alert" className="mt-3 w-full rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form
          onSubmit={handleTypedSubmit}
          className="mt-4 flex w-full items-center gap-2 rounded-2xl border border-cyan-500/25 bg-white p-2 shadow-lg shadow-slate-200/60 dark:border-cyan-400/20 dark:bg-[#0d1529]/95 dark:shadow-none"
        >
          <input
            type="text"
            value={typedInput}
            onChange={(e) => setTypedInput(e.target.value)}
            placeholder="Or type a message for J.A.R.V.I.S…"
            maxLength={4000}
            disabled={status === "thinking"}
            className="h-10 flex-1 bg-transparent px-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 disabled:opacity-60 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={status === "thinking" || !typedInput.trim()}
            aria-label="Send message to J.A.R.V.I.S."
            className="flex h-10 items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 text-xs font-semibold text-white transition hover:bg-cyan-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send size={15} />
            <span>Send</span>
          </button>
        </form>
      </div>

      <div className="flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-sm dark:border-white/10 dark:bg-[#0d1529]">
        <label className="flex cursor-pointer items-center gap-2 text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={handsFree}
            onChange={(e) => setHandsFree(e.target.checked)}
            className="accent-cyan-500 dark:accent-cyan-400"
          />
          <span>Hands-free continuous loop</span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          {voices.length > 0 && (
            <select
              aria-label="Select AI voice"
              value={selectedVoiceName}
              onChange={(e) => setSelectedVoiceName(e.target.value)}
              className="max-w-52 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none dark:border-white/10 dark:bg-[#141e32] dark:text-slate-200"
            >
              {voices.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          )}
          <label className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <span>Speed</span>
            <select
              aria-label="Voice speed"
              value={speechRate}
              onChange={(e) => setSpeechRate(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-800 outline-none dark:border-white/10 dark:bg-[#141e32] dark:text-slate-200"
            >
              <option value={0.9}>0.9x</option>
              <option value={1}>1.0x</option>
              <option value={1.15}>1.15x</option>
              <option value={1.3}>1.3x</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}
