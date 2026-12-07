export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: {
        transcript: string;
      };
    };
  };
}

export interface SpeechRecognitionErrorEventLike {
  error: string;
}

export interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function cleanTextForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " Code block omitted. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>-]{2,}/g, " ")
    .replace(/[*_#`]/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

const PREFERRED_VOICE_PATTERNS = [
  /google uk english male/i,
  /microsoft george/i,
  /microsoft ryan/i,
  /daniel/i,
  /arthur/i,
  /oliver/i,
  /google uk english/i,
  /microsoft libby/i,
  /google us english/i,
];

export function pickJarvisVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  for (const pattern of PREFERRED_VOICE_PATTERNS) {
    const match = voices.find((v) => pattern.test(v.name));
    if (match) return match;
  }

  const ukVoice = voices.find((v) => /^en-GB/i.test(v.lang));
  if (ukVoice) return ukVoice;

  const enVoice = voices.find((v) => /^en/i.test(v.lang));
  return enVoice ?? voices[0] ?? null;
}

export function playJarvisChime(kind: "activate" | "sent" | "error") {
  if (typeof window === "undefined") return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (kind === "activate") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.14);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (kind === "sent") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.1);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.16);
    } else {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.18);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.21);
    }

    osc.onended = () => {
      void ctx.close();
    };
  } catch {
    // Ignore audio context autoplay errors
  }
}

export function shouldUseBrowserSpeechRecognition(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  if (/Electron/i.test(navigator.userAgent || "")) return false;
  return getSpeechRecognitionConstructor() !== null;
}

export interface AudioCaptureController {
  stopAndTranscribe: () => void;
  cancel: () => void;
}

export async function startAudioRecordingCapture(options: {
  onLevel?: (level: number) => void;
  onTranscribing?: () => void;
  onTranscript: (text: string) => void;
  onEmpty?: () => void;
  onError: (message: string) => void;
  autoStopOnSilence?: boolean;
  maxDurationMs?: number;
}): Promise<AudioCaptureController | null> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === "undefined"
  ) {
    options.onError(
      "Microphone recording is not available in this window. Please type your command instead."
    );
    return null;
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    options.onError(
      "Microphone access denied or unavailable. Please allow microphone permission."
    );
    return null;
  }

  const candidateTypes = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg",
  ];
  const supportedType = candidateTypes.find(
    (t) => typeof MediaRecorder.isTypeSupported === "function" && MediaRecorder.isTypeSupported(t)
  );

  const chunks: Blob[] = [];
  const recorder = supportedType
    ? new MediaRecorder(stream, { mimeType: supportedType })
    : new MediaRecorder(stream);

  let cancelled = false;
  let stopped = false;
  let rafId: number | null = null;
  let maxTimer: number | null = null;
  let audioCtx: AudioContext | null = null;

  const cleanupMedia = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (maxTimer !== null) {
      window.clearTimeout(maxTimer);
      maxTimer = null;
    }
    for (const track of stream.getTracks()) {
      track.stop();
    }
    if (audioCtx) {
      void audioCtx.close();
      audioCtx = null;
    }
    options.onLevel?.(0);
  };

  const finishRecording = () => {
    if (stopped) return;
    stopped = true;
    try {
      if (recorder.state !== "inactive") {
        recorder.stop();
      }
    } catch {
      cleanupMedia();
    }
  };

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  recorder.onstop = async () => {
    cleanupMedia();
    if (cancelled) return;

    const blobType = recorder.mimeType || supportedType || "audio/webm";
    const audioBlob = new Blob(chunks, { type: blobType });
    if (audioBlob.size < 400) {
      options.onEmpty?.();
      return;
    }

    options.onTranscribing?.();
    try {
      const formData = new FormData();
      const ext = blobType.includes("mp4")
        ? "mp4"
        : blobType.includes("ogg")
        ? "ogg"
        : "webm";
      formData.append("audio", audioBlob, `voice.${ext}`);

      const res = await fetch("/api/voice/transcribe", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Voice transcription failed.");
      }
      const transcript = String(data.text || "").trim();
      if (!transcript) {
        options.onEmpty?.();
      } else {
        options.onTranscript(transcript);
      }
    } catch (err) {
      options.onError(
        err instanceof Error ? err.message : "Unable to transcribe recorded voice."
      );
    }
  };

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (AudioCtx) {
    try {
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const buffer = new Uint8Array(analyser.frequencyBinCount);
      let heardSpeech = false;
      let lastLoudAt = Date.now();
      const startedAt = Date.now();
      const silenceMs = 1500;
      const autoStop = options.autoStopOnSilence !== false;

      const tick = () => {
        if (stopped || cancelled) return;
        analyser.getByteFrequencyData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i++) sum += buffer[i];
        const level = Math.min(1, sum / buffer.length / 65);
        options.onLevel?.(level);

        const now = Date.now();
        if (level > 0.08) {
          heardSpeech = true;
          lastLoudAt = now;
        } else if (autoStop && heardSpeech && now - lastLoudAt >= silenceMs) {
          finishRecording();
          return;
        } else if (autoStop && !heardSpeech && now - startedAt >= 8000) {
          finishRecording();
          return;
        }

        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch {
      // Recorder still works even if AudioContext fails
    }
  }

  maxTimer = window.setTimeout(() => {
    finishRecording();
  }, options.maxDurationMs ?? 20000);

  recorder.start(250);

  return {
    stopAndTranscribe: () => {
      finishRecording();
    },
    cancel: () => {
      cancelled = true;
      finishRecording();
      cleanupMedia();
    },
  };
}
