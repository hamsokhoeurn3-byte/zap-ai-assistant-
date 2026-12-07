"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  AudioLines,
  Bot,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Film,
  Hash,
  ImagePlus,
  LoaderCircle,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  Plus,
  Send,
  Share2,
  Sparkles,
  SquarePen,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { MediaAttachment } from "@/lib/attachments";
import type { AuthUser } from "@/components/AuthForm";
import {
  CreateGroupModal,
  GroupMembersModal,
  type DirectoryUser,
  type GroupMember,
  type GroupSummary,
} from "@/components/GroupModals";
import JarvisHudShell from "@/components/JarvisHudShell";
import JarvisVoiceModal from "@/components/JarvisVoiceModal";
import {
  SendToSlackModal,
  SlackConnectModal,
  type SlackStatus,
} from "@/components/SlackModal";
import {
  cleanTextForSpeech,
  getSpeechRecognitionConstructor,
  pickJarvisVoice,
  shouldUseBrowserSpeechRecognition,
  startAudioRecordingCapture,
  type AudioCaptureController,
  type SpeechRecognitionLike,
} from "@/lib/voiceUtils";

type Message = {
  role: "user" | "model";
  text: string;
  attachments?: MediaAttachment[];
};
type ConversationSummary = {
  id: number;
  title: string;
  is_pinned: boolean;
  is_archived: boolean;
  share_token: string | null;
  created_at: string;
  updated_at: string;
};
type GroupMessage = {
  id: number;
  group_id: number;
  user_id: number;
  sender_name: string;
  sender_login_id: string | null;
  sender_role: string;
  message: string;
  attachments?: MediaAttachment[];
  created_at: string;
};

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentGallery({
  attachments,
  isSelf,
  onPreviewImage,
}: {
  attachments?: MediaAttachment[];
  isSelf?: boolean;
  onPreviewImage: (att: MediaAttachment) => void;
}) {
  if (!attachments || attachments.length === 0) return null;

  return (
    <div className="mb-2 grid gap-2 sm:grid-cols-2">
      {attachments.map((att) =>
        att.kind === "image" ? (
          <div
            key={att.id}
            className="group relative overflow-hidden rounded-xl border border-black/10 bg-black/5 dark:border-white/15 dark:bg-black/30"
          >
            <button
              type="button"
              onClick={() => onPreviewImage(att)}
              className="block w-full focus:outline-none"
              title={`View ${att.name}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={att.url}
                alt={att.name}
                className="max-h-64 w-full object-cover transition group-hover:scale-[1.02]"
              />
            </button>
            <a
              href={att.url}
              download={att.name}
              title={`Download ${att.name}`}
              className="absolute right-2 bottom-2 rounded-lg bg-slate-900/75 p-1.5 text-white opacity-0 transition group-hover:opacity-100"
            >
              <Download size={13} />
            </a>
          </div>
        ) : (
          <div
            key={att.id}
            className="overflow-hidden rounded-xl border border-black/10 bg-slate-950/90 dark:border-white/15"
          >
            <video
              src={att.url}
              controls
              playsInline
              preload="metadata"
              className="max-h-64 w-full bg-black"
            />
            <div
              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] ${
                isSelf ? "text-blue-100" : "text-slate-300"
              }`}
            >
              <span className="flex min-w-0 items-center gap-1.5 truncate">
                <Film size={12} className="shrink-0" />
                <span className="truncate">{att.name}</span>
              </span>
              <a
                href={att.url}
                download={att.name}
                className="shrink-0 rounded p-1 hover:bg-white/10"
                title={`Download ${att.name}`}
              >
                <Download size={12} />
              </a>
            </div>
          </div>
        )
      )}
    </div>
  );
}

const starters = [
  {
    title: "Guest reply",
    detail: "Draft a professional guest response",
    icon: MessageSquare,
    prompt:
      "Help me draft a professional guest response. Ask me for the guest message and property details you need.",
  },
  {
    title: "Email assistant",
    detail: "Write or summarize an email",
    icon: Mail,
    prompt:
      "Help me write a professional business email. Ask me for the context and recipient.",
  },
  {
    title: "Slack assistant",
    detail: "Prepare a message for team review",
    icon: Users,
    prompt: "Help me prepare a Slack message using our ZAP review format.",
  },
  {
    title: "Property assistant",
    detail: "Check accommodation procedures",
    icon: Building2,
    prompt:
      "Help me answer a property operations question. Ask me for the property and verified policy details.",
  },
];

function ChatWorkspaceBody({ user }: { user: AuthUser }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [directoryUsers, setDirectoryUsers] = useState<DirectoryUser[]>([]);
  const [groupLoading, setGroupLoading] = useState(false);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [showJarvisVoice, setShowJarvisVoice] = useState(false);
  const [slackStatus, setSlackStatus] = useState<SlackStatus | null>(null);
  const [showSlackModal, setShowSlackModal] = useState(false);
  const [slackBanner, setSlackBanner] = useState("");
  const [slackDraftText, setSlackDraftText] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingIdx, setSpeakingIdx] = useState<number | null>(null);
  const [isDictating, setIsDictating] = useState(false);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [recentsOpen, setRecentsOpen] = useState(true);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [openMenuConvId, setOpenMenuConvId] = useState<number | null>(null);
  const [renamingConvId, setRenamingConvId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [shareModalConv, setShareModalConv] = useState<ConversationSummary | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<MediaAttachment[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<MediaAttachment | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesRef = useRef<Message[]>([]);
  const activeConversationIdRef = useRef<number | null>(null);
  const dictationRef = useRef<SpeechRecognitionLike | null>(null);
  const dictationCaptureRef = useRef<AudioCaptureController | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  const canManage = user.role === "admin" || user.role === "manager";
  const activeGroup = groups.find((g) => g.id === activeGroupId) ?? null;

  const loadGroups = useCallback(async () => {
    try {
      const res = await fetch("/api/groups");
      if (!res.ok) return;
      const data = await res.json();
      setGroups(data.groups || []);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const syncConversationUrl = useCallback((convId: number | null) => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (convId !== null) {
      url.searchParams.set("c", String(convId));
      try {
        window.sessionStorage.setItem("zap_ai_active_conv", String(convId));
      } catch {
        // Ignore storage errors
      }
    } else {
      url.searchParams.delete("c");
      try {
        window.sessionStorage.removeItem("zap_ai_active_conv");
      } catch {
        // Ignore storage errors
      }
    }
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  }, []);

  const openConversation = useCallback(
    async (convId: number) => {
      setLoadingConversation(true);
      setActiveGroupId(null);
      setError("");
      try {
        const res = await fetch(`/api/conversations/${convId}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Unable to load conversation.");
        setActiveConversationId(convId);
        setMessages((data.messages || []) as Message[]);
        syncConversationUrl(convId);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load conversation.");
        syncConversationUrl(null);
      } finally {
        setLoadingConversation(false);
      }
    },
    [syncConversationUrl]
  );

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch("/api/conversations?includeArchived=1");
      if (!res.ok) return [] as ConversationSummary[];
      const data = await res.json();
      const list = (data.conversations || []) as ConversationSummary[];
      setConversations(list);
      return list;
    } catch {
      return [] as ConversationSummary[];
    }
  }, []);

  useEffect(() => {
    if (openMenuConvId === null) return;
    const closeMenu = () => setOpenMenuConvId(null);
    window.addEventListener("click", closeMenu);
    return () => window.removeEventListener("click", closeMenu);
  }, [openMenuConvId]);

  const sortConversations = useCallback((list: ConversationSummary[]) => {
    return [...list].sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
      const tDiff = new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      if (tDiff !== 0) return tDiff;
      return b.id - a.id;
    });
  }, []);

  const upsertConversationInList = useCallback(
    (convId: number, title: string) => {
      const now = new Date().toISOString();
      setConversations((prev) => {
        const existing = prev.find((c) => c.id === convId);
        const updated: ConversationSummary = existing
          ? {
              ...existing,
              title: title || existing.title,
              is_archived: false,
              updated_at: now,
            }
          : {
              id: convId,
              title: title || "New conversation",
              is_pinned: false,
              is_archived: false,
              share_token: null,
              created_at: now,
              updated_at: now,
            };
        return sortConversations([updated, ...prev.filter((c) => c.id !== convId)]);
      });
    },
    [sortConversations]
  );

  const loadSlackStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/slack/status");
      if (!res.ok) return;
      const data = (await res.json()) as SlackStatus;
      setSlackStatus(data);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const loadDirectoryUsers = useCallback(async () => {
    try {
      const res = await fetch("/api/users");
      if (!res.ok) return;
      const data = await res.json();
      setDirectoryUsers(data.users || []);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const loadGroupDetails = useCallback(
    async (groupId: number, showSpinner = false) => {
      if (showSpinner) setGroupLoading(true);
      try {
        const [msgRes, memRes] = await Promise.all([
          fetch(`/api/groups/${groupId}/messages`),
          fetch(`/api/groups/${groupId}/members`),
        ]);
        if (msgRes.ok) {
          const msgData = await msgRes.json();
          setGroupMessages(msgData.messages || []);
        }
        if (memRes.ok) {
          const memData = await memRes.json();
          setGroupMembers(memData.members || []);
        }
      } finally {
        if (showSpinner) setGroupLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadGroups();
    void loadSlackStatus();
    void loadConversations().then((list) => {
      if (typeof window === "undefined") return;
      const params = new URLSearchParams(window.location.search);
      const fromUrl = Number(params.get("c"));
      let fromSession = NaN;
      try {
        fromSession = Number(window.sessionStorage.getItem("zap_ai_active_conv"));
      } catch {
        // Ignore storage errors
      }
      const targetId =
        Number.isSafeInteger(fromUrl) && fromUrl > 0
          ? fromUrl
          : Number.isSafeInteger(fromSession) && fromSession > 0
          ? fromSession
          : null;

      if (targetId && list.some((c) => c.id === targetId)) {
        void openConversation(targetId);
      }
    });
  }, [loadGroups, loadSlackStatus, loadConversations, openConversation]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const slackParam = params.get("slack");
    if (!slackParam) return;

    if (slackParam === "connected") {
      setSlackBanner("Your Slack account is now connected.");
      void loadSlackStatus();
    } else if (slackParam === "not_configured") {
      setSlackBanner("");
    } else if (slackParam === "error") {
      const reason = params.get("reason") || "authorization_failed";
      setError(`Slack connection failed (${reason}).`);
    }
    setShowSlackModal(true);

    params.delete("slack");
    params.delete("reason");
    const cleanUrl = `${window.location.pathname}${
      params.toString() ? `?${params.toString()}` : ""
    }`;
    window.history.replaceState({}, "", cleanUrl);
  }, [loadSlackStatus]);

  useEffect(() => {
    if (activeGroupId === null) return;
    void loadGroupDetails(activeGroupId, true);
    const interval = setInterval(() => {
      void loadGroupDetails(activeGroupId, false);
    }, 5000);
    return () => clearInterval(interval);
  }, [activeGroupId, loadGroupDetails]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, groupMessages, loading, activeGroupId]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [input]);

  const speakReply = useCallback(
    (text: string, idx: number | null) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
      if (idx !== null && speakingIdx === idx) {
        window.speechSynthesis.cancel();
        setSpeakingIdx(null);
        return;
      }

      const spoken = cleanTextForSpeech(text);
      if (!spoken) return;

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(spoken);
      const voices = window.speechSynthesis.getVoices();
      const preferred = pickJarvisVoice(voices);
      if (preferred) utterance.voice = preferred;
      utterance.pitch = 0.94;
      utterance.rate = 1;

      setSpeakingIdx(idx);
      utterance.onend = () => setSpeakingIdx(null);
      utterance.onerror = () => setSpeakingIdx(null);
      window.speechSynthesis.speak(utterance);
    },
    [speakingIdx]
  );

  const stopDictation = useCallback((cancelCapture = true) => {
    if (cancelCapture && dictationCaptureRef.current) {
      dictationCaptureRef.current.cancel();
      dictationCaptureRef.current = null;
    }
    if (dictationRef.current) {
      try {
        dictationRef.current.stop();
      } catch {
        // Ignore already-stopped instance
      }
      dictationRef.current = null;
    }
    setIsDictating(false);
  }, []);

  const startRecordedDictation = useCallback(async () => {
    setError("");
    setIsDictating(true);
    const baseInput = input.trim();

    const controller = await startAudioRecordingCapture({
      onTranscript: (text) => {
        dictationCaptureRef.current = null;
        setIsDictating(false);
        setInput(baseInput ? `${baseInput} ${text}` : text);
      },
      onEmpty: () => {
        dictationCaptureRef.current = null;
        setIsDictating(false);
      },
      onError: (msg) => {
        dictationCaptureRef.current = null;
        setIsDictating(false);
        setError(msg);
      },
    });

    if (controller) {
      dictationCaptureRef.current = controller;
    } else {
      setIsDictating(false);
    }
  }, [input]);

  const toggleDictation = useCallback(() => {
    if (isDictating) {
      if (dictationCaptureRef.current) {
        dictationCaptureRef.current.stopAndTranscribe();
        return;
      }
      stopDictation();
      return;
    }

    if (!shouldUseBrowserSpeechRecognition()) {
      void startRecordedDictation();
      return;
    }

    const Recognition = getSpeechRecognitionConstructor();
    if (!Recognition) {
      void startRecordedDictation();
      return;
    }

    setError("");
    const recognition = new Recognition();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    dictationRef.current = recognition;
    setIsDictating(true);

    const baseInput = input.trim();
    let handledFallback = false;
    recognition.onresult = (event) => {
      let combined = "";
      for (let i = 0; i < event.results.length; i++) {
        combined += event.results[i][0]?.transcript ?? "";
      }
      const nextText = baseInput ? `${baseInput} ${combined.trim()}` : combined.trim();
      setInput(nextText);
    };
    recognition.onerror = (event) => {
      dictationRef.current = null;
      if (event.error === "network" || event.error === "service-not-allowed") {
        handledFallback = true;
        void startRecordedDictation();
        return;
      }
      setIsDictating(false);
    };
    recognition.onend = () => {
      dictationRef.current = null;
      if (!handledFallback) {
        setIsDictating(false);
      }
    };

    try {
      recognition.start();
    } catch {
      dictationRef.current = null;
      void startRecordedDictation();
    }
  }, [input, isDictating, startRecordedDictation, stopDictation]);

  const handleVoiceTurn = useCallback(
    async (spokenText: string) => {
      const base = messagesRef.current.slice(-22);
      const next: Message[] = [...base, { role: "user", text: spokenText }];
      setMessages((prev) => [...prev, { role: "user", text: spokenText }]);
      setError("");

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next,
          voiceMode: true,
          conversationId: activeConversationIdRef.current,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Request failed.");

      if (typeof data.conversationId === "number") {
        setActiveConversationId(data.conversationId);
        syncConversationUrl(data.conversationId);
        upsertConversationInList(data.conversationId, String(data.title || spokenText));
      }

      const reply = String(data.reply || "");
      setMessages((prev) => [...prev, { role: "model", text: reply }]);
      return reply;
    },
    [syncConversationUrl, upsertConversationInList]
  );

  async function handleFilesSelected(fileList: FileList | File[] | null) {
    if (!fileList) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const remainingSlots = 4 - pendingAttachments.length;
    if (remainingSlots <= 0) {
      setError("Maximum 4 photos or videos per message.");
      return;
    }

    const batch = files.slice(0, remainingSlots);
    const formData = new FormData();
    for (const file of batch) {
      formData.append("files", file);
    }

    setError("");
    setUploadingFiles(true);
    try {
      const res = await fetch("/api/uploads", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to upload file.");
      const uploaded = Array.isArray(data.attachments)
        ? (data.attachments as MediaAttachment[])
        : [];
      setPendingAttachments((prev) => [...prev, ...uploaded].slice(0, 4));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to upload file.");
    } finally {
      setUploadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function sendMessage(value = input) {
    const text = value.trim();
    const attachmentsToSend = value === input ? pendingAttachments : [];
    if ((!text && attachmentsToSend.length === 0) || loading || uploadingFiles) return;
    if (isDictating) stopDictation();

    if (activeGroupId !== null) {
      setInput("");
      setPendingAttachments([]);
      setError("");
      setLoading(true);
      try {
        const response = await fetch(`/api/groups/${activeGroupId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            attachments: attachmentsToSend,
          }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to send message.");
        setGroupMessages((prev) => [...prev, data.message]);
      } catch (e) {
        setPendingAttachments(attachmentsToSend);
        setError(e instanceof Error ? e.message : "Unable to send message.");
      } finally {
        setLoading(false);
      }
      return;
    }

    const userMsg: Message = {
      role: "user",
      text,
      ...(attachmentsToSend.length > 0 ? { attachments: attachmentsToSend } : {}),
    };
    const next: Message[] = [...messages, userMsg];
    const payloadMessages = next.slice(-24);
    setMessages(next);
    setInput("");
    setPendingAttachments([]);
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: payloadMessages,
          conversationId: activeConversationId,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Request failed.");
      if (typeof data.conversationId === "number") {
        setActiveConversationId(data.conversationId);
        syncConversationUrl(data.conversationId);
        upsertConversationInList(
          data.conversationId,
          String(
            data.title ||
              text ||
              (attachmentsToSend[0]?.kind === "video" ? "Shared video" : "Shared photo")
          )
        );
      }
      const updated = [...next, { role: "model" as const, text: String(data.reply) }];
      setMessages(updated);
      if (autoSpeak) {
        speakReply(String(data.reply), updated.length - 1);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to connect to Gemini.");
    } finally {
      setLoading(false);
    }
  }

  function newChat() {
    setActiveGroupId(null);
    setActiveConversationId(null);
    syncConversationUrl(null);
    setMessages([]);
    setPendingAttachments([]);
    setError("");
    setInput("");
  }

  async function patchConversation(
    convId: number,
    payload: {
      title?: string;
      is_pinned?: boolean;
      is_archived?: boolean;
      share?: boolean;
    }
  ): Promise<ConversationSummary | null> {
    const res = await fetch(`/api/conversations/${convId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Unable to update conversation.");
    }
    const updated = data.conversation as ConversationSummary;
    setConversations((prev) =>
      sortConversations(prev.map((c) => (c.id === convId ? updated : c)))
    );
    return updated;
  }

  async function handleTogglePin(conv: ConversationSummary) {
    setOpenMenuConvId(null);
    setError("");
    try {
      await patchConversation(conv.id, { is_pinned: !conv.is_pinned });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update pin status.");
    }
  }

  function startRename(conv: ConversationSummary) {
    setOpenMenuConvId(null);
    setRenamingConvId(conv.id);
    setRenameDraft(conv.title);
  }

  async function commitRename(convId: number) {
    const cleaned = renameDraft.replace(/\s+/g, " ").trim();
    setRenamingConvId(null);
    if (!cleaned) return;
    const current = conversations.find((c) => c.id === convId);
    if (current && current.title === cleaned) return;
    setError("");
    try {
      await patchConversation(convId, { title: cleaned });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to rename conversation.");
    }
  }

  async function handleShareConversation(conv: ConversationSummary) {
    setOpenMenuConvId(null);
    setError("");
    setShareCopied(false);
    setSharingBusy(true);
    try {
      const updated = await patchConversation(conv.id, { share: true });
      if (updated) {
        setShareModalConv(updated);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to generate share link.");
    } finally {
      setSharingBusy(false);
    }
  }

  async function handleRevokeShare(conv: ConversationSummary) {
    setSharingBusy(true);
    setError("");
    try {
      await patchConversation(conv.id, { share: false });
      setShareModalConv(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to revoke share link.");
    } finally {
      setSharingBusy(false);
    }
  }

  async function handleToggleArchive(conv: ConversationSummary) {
    setOpenMenuConvId(null);
    setError("");
    const nextArchived = !conv.is_archived;
    try {
      await patchConversation(conv.id, { is_archived: nextArchived });
      if (nextArchived && activeConversationId === conv.id) {
        newChat();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to archive conversation.");
    }
  }

  async function handleDeleteConversation(convId: number) {
    setOpenMenuConvId(null);
    try {
      const res = await fetch(`/api/conversations/${convId}`, { method: "DELETE" });
      if (!res.ok) return;
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConversationId === convId) {
        newChat();
      }
    } catch {
      // Ignore transient delete errors
    }
  }

  function openCreateGroup() {
    setError("");
    if (canManage) void loadDirectoryUsers();
    setShowCreateGroup(true);
  }

  function openMembersModal() {
    setError("");
    if (canManage) void loadDirectoryUsers();
    setShowMembersModal(true);
  }

  const sidebarInner = (
    <>
      <div className="mb-4 flex items-center justify-between gap-2">
        <button
          onClick={() => {
            newChat();
            setMobileNavOpen(false);
          }}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-blue-500"
        >
          <Plus size={16} /> New conversation
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close sidebar"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 md:hidden dark:text-slate-400 dark:hover:bg-white/5"
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto pb-28 pr-1">
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setRecentsOpen((prev) => !prev)}
            className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[.2em] text-slate-500 hover:text-slate-700 dark:text-cyan-400/80 dark:hover:text-cyan-300"
          >
            <span>Recents</span>
            {recentsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </button>
          <button
            type="button"
            onClick={() => {
              newChat();
              setMobileNavOpen(false);
            }}
            aria-label="New conversation"
            title="New conversation"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <SquarePen size={13} />
          </button>
        </div>

        {recentsOpen && (
          <div className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
            {conversations.filter((c) => !c.is_archived).length === 0 ? (
              <div className="px-3 py-2 text-xs text-slate-400 dark:text-slate-500">
                No previous chats yet.
              </div>
            ) : (
              conversations
                .filter((c) => !c.is_archived)
                .map((conv) => {
                  const isMenuOpen = openMenuConvId === conv.id;
                  const isRenaming = renamingConvId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      className={`group relative flex items-center justify-between rounded-lg transition hover:bg-slate-100 dark:hover:bg-white/5 ${
                        activeGroupId === null && activeConversationId === conv.id
                          ? "bg-slate-100 font-medium text-slate-950 dark:bg-cyan-500/15 dark:text-cyan-200"
                          : ""
                      }`}
                    >
                      {isRenaming ? (
                        <input
                          type="text"
                          autoFocus
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => void commitRename(conv.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void commitRename(conv.id);
                            } else if (e.key === "Escape") {
                              setRenamingConvId(null);
                            }
                          }}
                          maxLength={150}
                          className="mx-2 my-1 w-full rounded-md border border-blue-500 bg-white px-2 py-1 text-[13px] text-slate-900 outline-none dark:border-cyan-400 dark:bg-[#0d1930] dark:text-white"
                        />
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              void openConversation(conv.id);
                              setMobileNavOpen(false);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-1.5 px-3 py-2 text-left text-[13px]"
                            title={conv.title}
                          >
                            {conv.is_pinned && (
                              <Pin size={11} className="shrink-0 text-blue-600 dark:text-cyan-400" />
                            )}
                            <span className="truncate">{conv.title}</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuConvId((prev) => (prev === conv.id ? null : conv.id));
                            }}
                            aria-label={`Options for ${conv.title}`}
                            title="More options"
                            className={`mr-1.5 rounded-md p-1 text-slate-400 transition hover:bg-slate-200 hover:text-slate-800 dark:hover:bg-white/10 dark:hover:text-white ${
                              isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                            }`}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                        </>
                      )}

                      {isMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute top-full right-1 z-40 mt-1 w-44 rounded-2xl border border-slate-200 bg-white p-1.5 text-[13px] text-slate-700 shadow-xl dark:border-cyan-500/25 dark:bg-[#0d1930] dark:text-slate-200"
                        >
                          <button
                            type="button"
                            onClick={() => void handleTogglePin(conv)}
                            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-white/10"
                          >
                            <Pin size={14} className="text-slate-500 dark:text-cyan-300" />
                            <span>{conv.is_pinned ? "Unpin" : "Pin"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => startRename(conv)}
                            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-white/10"
                          >
                            <Pencil size={14} className="text-slate-500 dark:text-slate-300" />
                            <span>Rename</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleShareConversation(conv)}
                            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-white/10"
                          >
                            <Share2 size={14} className="text-slate-500 dark:text-slate-300" />
                            <span>Share</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleArchive(conv)}
                            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-white/10"
                          >
                            <Archive size={14} className="text-slate-500 dark:text-slate-300" />
                            <span>Archive</span>
                          </button>
                          <div className="my-1 border-t border-slate-100 dark:border-white/10" />
                          <button
                            type="button"
                            onClick={() => void handleDeleteConversation(conv.id)}
                            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/15"
                          >
                            <Trash2 size={14} />
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
            )}

            {conversations.some((c) => c.is_archived) && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setArchivedOpen((prev) => !prev)}
                  className="flex w-full items-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300"
                >
                  <Archive size={12} />
                  <span>
                    Archived ({conversations.filter((c) => c.is_archived).length})
                  </span>
                  {archivedOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
                {archivedOpen && (
                  <div className="mt-1 space-y-1 pl-2">
                    {conversations
                      .filter((c) => c.is_archived)
                      .map((conv) => (
                        <div
                          key={conv.id}
                          className="group flex items-center justify-between rounded-lg text-slate-500 transition hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/5"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              void openConversation(conv.id);
                              setMobileNavOpen(false);
                            }}
                            className="min-w-0 flex-1 truncate px-2.5 py-1.5 text-left text-xs"
                            title={conv.title}
                          >
                            {conv.title}
                          </button>
                          <div className="flex items-center gap-0.5 pr-1 opacity-0 transition group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => void handleToggleArchive(conv)}
                              title="Unarchive"
                              aria-label={`Unarchive ${conv.title}`}
                              className="rounded p-1 hover:bg-slate-200 hover:text-slate-800 dark:hover:bg-white/10 dark:hover:text-white"
                            >
                              <Archive size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteConversation(conv.id)}
                              title="Delete permanently"
                              aria-label={`Delete ${conv.title}`}
                              className="rounded p-1 hover:bg-red-500/10 hover:text-red-500"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="mb-2 mt-6 flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-[.2em] text-slate-500 dark:text-cyan-400/80">
            Groups
          </span>
          {canManage && (
            <button
              type="button"
              onClick={openCreateGroup}
              aria-label="Create group"
              title="Create group"
              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <Plus size={14} />
            </button>
          )}
        </div>
        <div className="space-y-1 text-sm text-slate-700 dark:text-slate-300">
          {groups.length === 0 ? (
            <div className="px-3 py-2 text-xs text-slate-400 dark:text-slate-500">
              {canManage ? "No groups yet. Click + to create one." : "No groups assigned yet."}
            </div>
          ) : (
            groups.map((g) => (
              <button
                key={g.id}
                onClick={() => {
                  setActiveGroupId(g.id);
                  setError("");
                  setMobileNavOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition hover:bg-slate-100 dark:hover:bg-white/5 ${
                  activeGroupId === g.id
                    ? "bg-blue-50 text-blue-700 dark:bg-cyan-500/15 dark:text-cyan-200"
                    : ""
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Hash size={15} className="shrink-0 text-slate-400" />
                  <span className="truncate text-[13px]">{g.name}</span>
                </span>
                <span className="ml-2 shrink-0 text-[11px] text-slate-400 dark:text-slate-500">
                  {g.member_count}
                </span>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="mt-4 border-t border-slate-200 pt-3 dark:border-cyan-500/20">
        <button
          type="button"
          onClick={() => {
            setSlackBanner("");
            void loadSlackStatus();
            setShowSlackModal(true);
          }}
          className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-[#0d1930] dark:text-slate-300 dark:hover:bg-white/[0.07]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                slackStatus?.connected ? "bg-emerald-500" : "bg-slate-400"
              }`}
            />
            <span className="truncate">
              {slackStatus?.connected
                ? slackStatus.connection?.teamName || "Slack Connected"
                : "Connect Slack"}
            </span>
          </span>
          <span className="shrink-0 text-[10px] text-slate-400">
            {slackStatus?.connected ? "Manage" : "Setup"}
          </span>
        </button>
      </div>
    </>
  );

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1440px] flex-1 overflow-hidden">
      {sidebarOpen && (
        <aside className="hidden h-full w-64 shrink-0 flex-col border-r border-slate-200 bg-white p-4 md:flex dark:border-cyan-500/20 dark:bg-[#081226]/95">
          {sidebarInner}
        </aside>
      )}

      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 dark:bg-black/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-72 flex-col border-r border-slate-200 bg-white p-4 dark:border-cyan-500/20 dark:bg-[#081226]">
            {sidebarInner}
          </aside>
        </div>
      )}

      <section className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white/70 px-3 sm:px-4 md:px-6 dark:border-cyan-500/15 dark:bg-[#071024]/70">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open chat sidebar"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 md:hidden dark:text-slate-400 dark:hover:bg-white/5"
            >
              <PanelLeftClose size={17} />
            </button>
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              aria-label="Toggle chat sidebar"
              className="hidden rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 md:inline-flex dark:text-slate-400 dark:hover:bg-white/5"
            >
              <PanelLeftClose size={17} />
            </button>
            <div className="truncate text-xs font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
              {activeGroup
                ? activeGroup.name
                : conversations.find((c) => c.id === activeConversationId)?.title ||
                  "J.A.R.V.I.S. AI Workspace"}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeGroup ? (
              <button
                type="button"
                onClick={openMembersModal}
                className="flex items-center gap-1.5 rounded-lg border border-blue-500/25 bg-blue-500/10 px-3 py-1 text-xs font-medium text-blue-700 transition hover:bg-blue-500/15 dark:border-blue-400/25 dark:text-blue-200 dark:hover:bg-blue-500/20"
              >
                {canManage ? <UserPlus size={13} /> : <Users size={13} />}
                <span>{`Members (${groupMembers.length || activeGroup.member_count})`}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (autoSpeak && typeof window !== "undefined" && "speechSynthesis" in window) {
                      window.speechSynthesis.cancel();
                      setSpeakingIdx(null);
                    }
                    setAutoSpeak((prev) => !prev);
                  }}
                  aria-label={autoSpeak ? "Disable spoken replies" : "Enable spoken replies"}
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium transition sm:px-2.5 ${
                    autoSpeak
                      ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:border-cyan-400/40 dark:text-cyan-200"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300"
                  }`}
                >
                  {autoSpeak ? <Volume2 size={13} /> : <VolumeX size={13} />}
                  <span className="hidden sm:inline">{autoSpeak ? "Voice On" : "Voice Off"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== "undefined" && "speechSynthesis" in window) {
                      window.speechSynthesis.cancel();
                      setSpeakingIdx(null);
                    }
                    stopDictation();
                    setShowJarvisVoice(true);
                  }}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/15 px-2.5 py-1 text-xs font-semibold text-cyan-800 transition hover:bg-cyan-500/25 sm:px-3 dark:border-cyan-400/35 dark:text-cyan-200"
                >
                  <AudioLines size={13} />
                  <span>Voice Core</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-4 sm:py-6 md:px-8">
          <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col">
            {activeGroup ? (
              groupLoading ? (
                <div className="my-auto flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                  <LoaderCircle size={18} className="animate-spin text-blue-500 dark:text-blue-400" />
                  Loading group messages…
                </div>
              ) : groupMessages.length === 0 ? (
                <div className="my-auto py-8 text-center">
                  <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-blue-500/20 bg-blue-500/10 text-blue-600 dark:border-blue-400/20 dark:text-blue-300">
                    <Users size={26} />
                  </div>
                  <h2 className="text-xl font-semibold">{activeGroup.name}</h2>
                  <p className="mx-auto mt-2 max-w-md text-xs leading-5 text-slate-500 dark:text-slate-400">
                    {activeGroup.description ||
                      "No messages yet. Start the conversation with your team below."}
                  </p>
                </div>
              ) : (
                <div className="flex-1 space-y-5 pb-4">
                  {groupMessages.map((gm) => {
                    const isSelf = gm.user_id === user.id;
                    return (
                      <div key={gm.id} className={`flex flex-col ${isSelf ? "items-end" : "items-start"}`}>
                        <div className="mb-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-medium text-slate-700 dark:text-slate-300">
                            {isSelf ? "You" : gm.sender_name}
                          </span>
                          <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.2 text-[9px] uppercase text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
                            {gm.sender_role}
                          </span>
                        </div>
                        <div
                          className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-6 sm:max-w-[85%] sm:px-4 sm:py-3 sm:leading-7 ${
                            isSelf
                              ? "bg-blue-600 text-white"
                              : "border border-slate-200 bg-white text-slate-800 shadow-sm dark:border-cyan-500/20 dark:bg-[#081226] dark:text-slate-200 dark:shadow-none"
                          }`}
                        >
                          <AttachmentGallery
                            attachments={gm.attachments}
                            isSelf={isSelf}
                            onPreviewImage={setPreviewAttachment}
                          />
                          {gm.message && (
                            <div className="whitespace-pre-wrap">{gm.message}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )
            ) : loadingConversation ? (
              <div className="my-auto flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <LoaderCircle size={18} className="animate-spin text-cyan-500" />
                Loading conversation…
              </div>
            ) : messages.length === 0 ? (
              <div className="my-auto py-8">
                <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-cyan-500/25 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300">
                  <Sparkles size={31} />
                </div>
                <h1 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl md:text-4xl">
                  J.A.R.V.I.S. AI Assistant
                </h1>
                <p className="mx-auto mb-7 mt-3 max-w-lg text-center text-xs leading-6 text-slate-500 sm:mb-9 sm:text-sm dark:text-slate-400">
                  Your workspace for guest communication, email drafts, Slack messages, and property operations.
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {starters.map((item) => (
                    <button
                      key={item.title}
                      onClick={() => sendMessage(item.prompt)}
                      className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-cyan-400/60 hover:bg-slate-50 sm:p-5 dark:border-cyan-500/20 dark:bg-[#081226] dark:shadow-none dark:hover:border-cyan-400/40"
                    >
                      <item.icon size={21} className="mb-4 text-cyan-600 dark:text-cyan-300" />
                      <div className="text-sm font-semibold">{item.title}</div>
                      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {item.detail}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex-1 space-y-6 pb-4">
                {messages.map((m, i) => (
                  <div
                    key={i}
                    className={`flex gap-3 ${m.role === "user" ? "justify-end" : "justify-start"}`}
                  >
                    {m.role === "model" && (
                      <div className="h-fit rounded-xl bg-cyan-500/10 p-2 text-cyan-600 dark:text-cyan-300">
                        <Bot size={19} />
                      </div>
                    )}
                    <div
                      className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-6 sm:max-w-[85%] sm:px-4 sm:py-3 sm:leading-7 ${
                        m.role === "user"
                          ? "bg-blue-600 text-white"
                          : "border border-slate-200 bg-white text-slate-800 shadow-sm dark:border-cyan-500/20 dark:bg-[#081226] dark:text-slate-200 dark:shadow-none"
                      }`}
                    >
                      <AttachmentGallery
                        attachments={m.attachments}
                        isSelf={m.role === "user"}
                        onPreviewImage={setPreviewAttachment}
                      />
                      {m.text && <div className="whitespace-pre-wrap">{m.text}</div>}
                      {m.role === "model" && (
                        <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSlackDraftText(m.text)}
                            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-500 transition hover:border-blue-500/40 hover:text-blue-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400 dark:hover:border-blue-400/30 dark:hover:text-blue-200"
                          >
                            <Send size={11} />
                            <span>Send to Slack</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => speakReply(m.text, i)}
                            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-500 transition hover:border-cyan-500/40 hover:text-cyan-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400 dark:hover:border-cyan-400/30 dark:hover:text-cyan-200"
                          >
                            {speakingIdx === i ? <VolumeX size={12} /> : <Volume2 size={12} />}
                            <span>{speakingIdx === i ? "Stop" : "Listen"}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {loading && (
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <LoaderCircle size={16} className="animate-spin" /> Gemini is thinking…
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0 bg-slate-100 px-2.5 pb-3 pt-2 sm:px-4 sm:pb-4 md:px-8 dark:bg-[#050b18]">
          <div className="mx-auto w-full max-w-4xl">
            {error && (
              <div
                role="alert"
                className="mb-3 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              multiple
              className="hidden"
              onChange={(e) => void handleFilesSelected(e.target.files)}
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files?.length) {
                  void handleFilesSelected(e.dataTransfer.files);
                }
              }}
              className="rounded-2xl border border-slate-200 bg-white p-2 shadow-lg shadow-slate-200/70 sm:p-2.5 dark:border-cyan-500/25 dark:bg-[#081226] dark:shadow-2xl dark:shadow-black/20"
            >
              {(pendingAttachments.length > 0 || uploadingFiles) && (
                <div className="mb-2 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-2.5 dark:border-white/10">
                  {pendingAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-1.5 pr-2 text-xs dark:border-cyan-500/25 dark:bg-[#0d1930]"
                    >
                      {att.kind === "image" ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={att.url}
                          alt={att.name}
                          className="h-9 w-9 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-300">
                          <Film size={16} />
                        </div>
                      )}
                      <div className="max-w-36 min-w-0">
                        <div className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {att.name}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {att.kind.toUpperCase()} · {formatFileSize(att.size)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                        }
                        aria-label={`Remove ${att.name}`}
                        className="rounded-md p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                  {uploadingFiles && (
                    <div className="flex items-center gap-1.5 px-2 text-xs text-cyan-600 dark:text-cyan-300">
                      <LoaderCircle size={14} className="animate-spin" />
                      <span>Uploading media…</span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-end gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={loading || uploadingFiles || pendingAttachments.length >= 4}
                  aria-label="Upload photo or video"
                  title="Attach photo or video (max 25 MB)"
                  className="mb-0.5 shrink-0 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-slate-600 transition hover:border-cyan-500/50 hover:text-cyan-700 disabled:cursor-not-allowed disabled:opacity-45 sm:p-3 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:border-cyan-400/40 dark:hover:text-cyan-200"
                >
                  <ImagePlus size={17} />
                </button>
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onPaste={(e) => {
                    const pastedFiles = Array.from(e.clipboardData?.files || []).filter(
                      (f) => f.type.startsWith("image/") || f.type.startsWith("video/")
                    );
                    if (pastedFiles.length > 0) {
                      e.preventDefault();
                      void handleFilesSelected(pastedFiles);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void sendMessage();
                    }
                  }}
                  placeholder={
                    activeGroup
                      ? `Message #${activeGroup.name} or attach photo/video…`
                      : isDictating
                      ? "Listening… speak now"
                      : "Ask J.A.R.V.I.S. AI Assistant or attach photo/video…"
                  }
                  rows={1}
                  className="max-h-36 min-h-11 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-2.5 text-sm leading-6 outline-none placeholder:text-slate-400 sm:px-3 dark:placeholder:text-slate-500"
                />
                {!activeGroup && (
                  <button
                    type="button"
                    onClick={toggleDictation}
                    aria-label={isDictating ? "Stop voice input" : "Start voice input"}
                    title={isDictating ? "Stop listening" : "Speak message"}
                    className={`mb-0.5 shrink-0 rounded-xl border p-2.5 transition sm:p-3 ${
                      isDictating
                        ? "animate-pulse border-cyan-500/60 bg-cyan-500/15 text-cyan-700 dark:border-cyan-400/60 dark:bg-cyan-500/20 dark:text-cyan-200"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:border-cyan-500/50 hover:text-cyan-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:border-cyan-400/40 dark:hover:text-cyan-200"
                    }`}
                  >
                    {isDictating ? <MicOff size={17} /> : <Mic size={17} />}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={
                    loading ||
                    uploadingFiles ||
                    (!input.trim() && pendingAttachments.length === 0)
                  }
                  aria-label="Send message"
                  className="mb-0.5 shrink-0 rounded-xl bg-blue-600 p-2.5 text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40 sm:p-3"
                >
                  {loading ? <LoaderCircle size={17} className="animate-spin" /> : <Send size={17} />}
                </button>
              </div>
            </form>
            <p className="mt-2 text-center text-[10px] leading-5 text-slate-400 dark:text-slate-500">
              {activeGroup
                ? "Group messages are saved for members of this group."
                : "AI can make mistakes. Verify property policies and important guest information before sending."}
            </p>
          </div>
        </div>
      </section>

      {showCreateGroup && canManage && (
        <CreateGroupModal
          currentUserId={user.id}
          users={directoryUsers}
          onClose={() => setShowCreateGroup(false)}
          onCreated={(createdGroup) => {
            setGroups((prev) => [createdGroup, ...prev]);
            setActiveGroupId(createdGroup.id);
            setShowCreateGroup(false);
          }}
        />
      )}

      {showMembersModal && activeGroup && (
        <GroupMembersModal
          group={activeGroup}
          members={groupMembers}
          allUsers={directoryUsers}
          canManage={canManage}
          onClose={() => setShowMembersModal(false)}
          onMembersChanged={(updatedMembers) => {
            setGroupMembers(updatedMembers);
            setGroups((prev) =>
              prev.map((g) =>
                g.id === activeGroup.id ? { ...g, member_count: updatedMembers.length } : g
              )
            );
          }}
        />
      )}

      {showJarvisVoice && (
        <JarvisVoiceModal
          onClose={() => setShowJarvisVoice(false)}
          onVoiceTurn={handleVoiceTurn}
        />
      )}

      {showSlackModal && (
        <SlackConnectModal
          status={slackStatus}
          bannerMessage={slackBanner}
          onClose={() => {
            setShowSlackModal(false);
            setSlackBanner("");
          }}
          onDisconnected={() => {
            setSlackBanner("");
            void loadSlackStatus();
          }}
        />
      )}

      {slackDraftText !== null && (
        <SendToSlackModal
          initialText={slackDraftText}
          slackConnected={Boolean(slackStatus?.connected)}
          onOpenConnect={() => {
            setSlackBanner("");
            void loadSlackStatus();
            setShowSlackModal(true);
          }}
          onClose={() => setSlackDraftText(null)}
        />
      )}

      {shareModalConv && shareModalConv.share_token && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 dark:bg-black/70"
          onClick={() => setShareModalConv(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-cyan-500/25 dark:bg-[#081226] dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Share2 size={18} className="text-blue-600 dark:text-cyan-400" />
                <h2 className="text-base font-semibold">Share Conversation</h2>
              </div>
              <button
                type="button"
                onClick={() => setShareModalConv(null)}
                aria-label="Close share dialog"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X size={17} />
              </button>
            </div>

            <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
              Share this link with any signed-in ZAP AI team member so they can view{" "}
              <strong className="text-slate-700 dark:text-slate-200">
                {shareModalConv.title}
              </strong>{" "}
              (read-only).
            </p>

            <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-white/10 dark:bg-[#0d1930]">
              <input
                type="text"
                readOnly
                value={
                  typeof window !== "undefined"
                    ? `${window.location.origin}/share/${shareModalConv.share_token}`
                    : `/share/${shareModalConv.share_token}`
                }
                className="min-w-0 flex-1 bg-transparent px-2 text-xs text-slate-700 outline-none dark:text-slate-200"
              />
              <button
                type="button"
                onClick={() => {
                  const url = `${window.location.origin}/share/${shareModalConv.share_token}`;
                  void navigator.clipboard.writeText(url).then(() => {
                    setShareCopied(true);
                    setTimeout(() => setShareCopied(false), 2000);
                  });
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
              >
                {shareCopied ? <Check size={13} /> : <Copy size={13} />}
                <span>{shareCopied ? "Copied" : "Copy link"}</span>
              </button>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={sharingBusy}
                onClick={() => void handleRevokeShare(shareModalConv)}
                className="rounded-xl border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-300"
              >
                Stop sharing
              </button>
              <a
                href={`/share/${shareModalConv.share_token}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/10"
              >
                <ExternalLink size={13} />
                <span>Open link</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {previewAttachment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm"
          onClick={() => setPreviewAttachment(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl border border-white/15 bg-[#081226] p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-3 px-1 text-xs text-slate-200">
              <span className="truncate font-medium">{previewAttachment.name}</span>
              <div className="flex items-center gap-2">
                <a
                  href={previewAttachment.url}
                  download={previewAttachment.name}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] hover:bg-white/10"
                >
                  <Download size={12} />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(null)}
                  aria-label="Close preview"
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewAttachment.url}
              alt={previewAttachment.name}
              className="max-h-[80vh] w-auto rounded-xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChatWorkspace() {
  return (
    <JarvisHudShell
      activeTab="ai-chat"
      onBeforeLogout={() => {
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          window.speechSynthesis.cancel();
        }
      }}
    >
      {(user) => <ChatWorkspaceBody user={user} />}
    </JarvisHudShell>
  );
}
