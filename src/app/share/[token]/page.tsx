"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Bot, Film, LoaderCircle, Share2 } from "lucide-react";
import JarvisHudShell from "@/components/JarvisHudShell";
import type { MediaAttachment } from "@/lib/attachments";

type SharedData = {
  conversation: {
    id: number;
    title: string;
    ownerName: string;
    created_at: string;
    updated_at: string;
  };
  messages: Array<{
    id: number;
    role: "user" | "model";
    text: string;
    attachments?: MediaAttachment[];
    created_at: string;
  }>;
};

function SharedConversationBody({ token }: { token: string }) {
  const [data, setData] = useState<SharedData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/conversations/shared/${encodeURIComponent(token)}`)
      .then(async (res) => {
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.error || "Shared conversation not found.");
        return payload as SharedData;
      })
      .then((payload) => {
        if (active) setData(payload);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load shared chat.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm dark:border-cyan-500/20 dark:bg-[#081226]/90 dark:shadow-none">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
              <Share2 size={14} />
              <span>Shared ZAP AI Conversation</span>
            </div>
            {data && (
              <h1 className="mt-1 truncate text-base font-semibold text-slate-900 dark:text-white">
                {data.conversation.title}
              </h1>
            )}
            {data && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Shared by {data.conversation.ownerName}
              </p>
            )}
          </div>

          <Link
            href="/chat"
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-500"
          >
            <ArrowLeft size={14} />
            <span>Open AI Chat</span>
          </Link>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500 dark:text-slate-400">
            <LoaderCircle size={18} className="animate-spin text-cyan-500" />
            Loading shared conversation…
          </div>
        ) : error || !data ? (
          <div className="rounded-2xl border border-red-500/25 bg-red-500/10 p-5 text-sm text-red-700 dark:text-red-300">
            {error || "This shared conversation link is invalid or was revoked."}
          </div>
        ) : (
          <div className="space-y-5 pb-6">
            {data.messages.map((m) => (
              <div
                key={m.id}
                className={`flex gap-3 ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {m.role === "model" && (
                  <div className="h-fit rounded-xl bg-cyan-500/10 p-2 text-cyan-600 dark:text-cyan-300">
                    <Bot size={19} />
                  </div>
                )}
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-7 ${
                    m.role === "user"
                      ? "bg-blue-600 text-white"
                      : "border border-slate-200 bg-white text-slate-800 shadow-sm dark:border-cyan-500/20 dark:bg-[#081226] dark:text-slate-200 dark:shadow-none"
                  }`}
                >
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="mb-2 grid gap-2 sm:grid-cols-2">
                      {m.attachments.map((att) =>
                        att.kind === "image" ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            key={att.id}
                            src={att.url}
                            alt={att.name}
                            className="max-h-64 w-full rounded-xl object-cover"
                          />
                        ) : (
                          <div
                            key={att.id}
                            className="overflow-hidden rounded-xl border border-black/15 bg-black"
                          >
                            <video
                              src={att.url}
                              controls
                              playsInline
                              preload="metadata"
                              className="max-h-64 w-full"
                            />
                            <div className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-slate-300">
                              <Film size={12} />
                              <span className="truncate">{att.name}</span>
                            </div>
                          </div>
                        )
                      )}
                    </div>
                  )}
                  {m.text && <div className="whitespace-pre-wrap">{m.text}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function SharedConversationPage() {
  const params = useParams<{ token: string }>();
  const token = String(params?.token || "");

  return (
    <JarvisHudShell activeTab="ai-chat">
      {() => <SharedConversationBody token={token} />}
    </JarvisHudShell>
  );
}
