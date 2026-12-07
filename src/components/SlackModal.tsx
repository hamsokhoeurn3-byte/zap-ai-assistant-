"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, Hash, LoaderCircle, Lock, Send, Unlink, X } from "lucide-react";

export type SlackStatus = {
  configured: boolean;
  redirectUri: string;
  connected: boolean;
  connection: {
    teamId: string | null;
    teamName: string | null;
    externalUserId: string | null;
    accountName: string | null;
    accountEmail: string | null;
    scopes: string | null;
    updatedAt: string;
  } | null;
};

type SlackChannel = {
  id: string;
  name: string;
  isPrivate: boolean;
};

interface SlackConnectModalProps {
  status: SlackStatus | null;
  bannerMessage?: string;
  onClose: () => void;
  onDisconnected: () => void;
}

export function SlackConnectModal({
  status,
  bannerMessage,
  onClose,
  onDisconnected,
}: SlackConnectModalProps) {
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState("");

  async function handleDisconnect() {
    if (disconnecting) return;
    setError("");
    setDisconnecting(true);
    try {
      const res = await fetch("/api/slack/disconnect", { method: "POST" });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Unable to disconnect Slack.");
      }
      onDisconnected();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to disconnect Slack.");
    } finally {
      setDisconnecting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 dark:bg-black/70">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#10182b] dark:text-slate-100">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Slack Workspace Connection</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Connect your ZAP workspace Slack account with OAuth 2.0
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200"
          >
            <X size={18} />
          </button>
        </div>

        {bannerMessage && (
          <div className="mb-4 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
            {bannerMessage}
          </div>
        )}

        {error && (
          <div role="alert" className="mb-4 rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {!status ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500 dark:text-slate-400">
            <LoaderCircle size={16} className="animate-spin" />
            Checking Slack status…
          </div>
        ) : status.connected && status.connection ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 size={16} />
                <span>Connected to {status.connection.teamName || "Slack Workspace"}</span>
              </div>
              <div className="mt-2 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                {status.connection.accountName && (
                  <div>Account: <span className="font-medium">{status.connection.accountName}</span></div>
                )}
                {status.connection.accountEmail && (
                  <div>Email: <span className="font-medium">{status.connection.accountEmail}</span></div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => window.location.assign("/api/slack/connect")}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
              >
                Reconnect Slack
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={disconnecting}
                className="flex items-center gap-1.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
              >
                {disconnecting ? <LoaderCircle size={14} className="animate-spin" /> : <Unlink size={14} />}
                <span>Disconnect</span>
              </button>
            </div>
          </div>
        ) : status.configured ? (
          <div className="space-y-4">
            <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
              Sign in with your ZAP workspace Slack email so you can send approved AI drafts directly to your Slack channels.
            </p>
            <button
              type="button"
              onClick={() => window.location.assign("/api/slack/connect")}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-semibold text-white transition hover:bg-blue-500"
            >
              <ExternalLink size={16} />
              <span>Connect with Slack</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3 text-xs leading-5 text-slate-600 dark:text-slate-300">
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-amber-800 dark:text-amber-200">
              Slack OAuth credentials are not set in <code>.env.local</code> yet.
            </div>
            <ol className="list-decimal space-y-1.5 pl-4">
              <li>
                Open <strong>https://api.slack.com/apps</strong> → <strong>Create New App → From scratch</strong> and pick your ZAP Slack workspace.
              </li>
              <li>
                In <strong>OAuth &amp; Permissions → Redirect URLs</strong>, add:
                <div className="mt-1 rounded-lg bg-slate-100 px-2.5 py-1.5 font-mono text-[11px] text-slate-800 dark:bg-[#141e32] dark:text-slate-200">
                  {status.redirectUri}
                </div>
              </li>
              <li>
                Under <strong>User Token Scopes</strong>, add: <code>chat:write</code>, <code>channels:read</code>, <code>groups:read</code>, <code>im:read</code>, <code>mpim:read</code>, <code>users:read</code>, <code>users:read.email</code>.
              </li>
              <li>
                Copy <strong>Client ID</strong> and <strong>Client Secret</strong> from <strong>Basic Information</strong> into <code>.env.local</code> (<code>SLACK_CLIENT_ID</code> &amp; <code>SLACK_CLIENT_SECRET</code>) and restart <code>npm run dev</code>.
              </li>
            </ol>
          </div>
        )}
      </div>
    </div>
  );
}

interface SendToSlackModalProps {
  initialText: string;
  slackConnected: boolean;
  onOpenConnect: () => void;
  onClose: () => void;
}

export function SendToSlackModal({
  initialText,
  slackConnected,
  onOpenConnect,
  onClose,
}: SendToSlackModalProps) {
  const [channels, setChannels] = useState<SlackChannel[]>([]);
  const [channelId, setChannelId] = useState("");
  const [text, setText] = useState(initialText);
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sentChannel, setSentChannel] = useState("");

  useEffect(() => {
    if (!slackConnected) return;
    let active = true;
    setLoadingChannels(true);
    fetch("/api/slack/channels")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Unable to load Slack channels.");
        return (data.channels || []) as SlackChannel[];
      })
      .then((list) => {
        if (!active) return;
        setChannels(list);
        if (list.length > 0) setChannelId(list[0].id);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Unable to load Slack channels.");
      })
      .finally(() => {
        if (active) setLoadingChannels(false);
      });
    return () => {
      active = false;
    };
  }, [slackConnected]);

  async function handleSend(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending || !channelId || !text.trim()) return;
    setError("");
    setSending(true);
    try {
      const res = await fetch("/api/slack/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId, text: text.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to send to Slack.");
      const picked = channels.find((c) => c.id === channelId);
      setSentChannel(picked ? `#${picked.name}` : "Slack");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send to Slack.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 dark:bg-black/70">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#10182b] dark:text-slate-100">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">Review &amp; Send to Slack</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200"
          >
            <X size={18} />
          </button>
        </div>

        {!slackConnected ? (
          <div className="space-y-4">
            <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
              Connect your ZAP workspace Slack account first so you can choose a channel and send this draft.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenConnect();
                }}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Connect Slack
              </button>
            </div>
          </div>
        ) : sentChannel ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 size={16} />
              <span>Message sent to {sentChannel} successfully.</span>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSend} className="space-y-4">
            {error && (
              <div role="alert" className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="slack-channel" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Slack channel
              </label>
              {loadingChannels ? (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <LoaderCircle size={14} className="animate-spin" />
                  Loading channels…
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 dark:border-white/10 dark:bg-[#141e32]">
                  {channels.find((c) => c.id === channelId)?.isPrivate ? (
                    <Lock size={14} className="shrink-0 text-slate-400" />
                  ) : (
                    <Hash size={14} className="shrink-0 text-slate-400" />
                  )}
                  <select
                    id="slack-channel"
                    value={channelId}
                    onChange={(e) => setChannelId(e.target.value)}
                    required
                    className="h-10 w-full bg-transparent text-sm outline-none dark:text-slate-100"
                  >
                    {channels.length === 0 ? (
                      <option value="">No channels found</option>
                    ) : (
                      channels.map((c) => (
                        <option key={c.id} value={c.id} className="bg-white text-slate-900 dark:bg-[#141e32] dark:text-slate-100">
                          {c.isPrivate ? `[Private] #${c.name}` : `#${c.name}`}
                        </option>
                      ))
                    )}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="slack-message" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Message (review before sending)
              </label>
              <textarea
                id="slack-message"
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={6}
                maxLength={4000}
                required
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-6 outline-none focus:border-blue-500/60 dark:border-white/10 dark:bg-[#141e32]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sending || loadingChannels || !channelId || !text.trim()}
                className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {sending ? <LoaderCircle size={14} className="animate-spin" /> : <Send size={14} />}
                <span>Send to Slack</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
