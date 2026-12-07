"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Inbox,
  LoaderCircle,
  Mail,
  Paperclip,
  RefreshCw,
  Reply,
  Search,
  Send,
  Unlink,
} from "lucide-react";
import JarvisHudShell from "@/components/JarvisHudShell";
import type { GmailMessageDetail, GmailMessageSummary } from "@/lib/gmail";

type GmailStatusResponse = {
  configured: boolean;
  redirectUri: string;
  pluginStatus: "available" | "coming_soon" | "disabled";
  installStatus: "installed" | "enabled" | "disabled" | null;
  permissions: {
    can_install: boolean;
    can_connect: boolean;
    can_use: boolean;
    can_manage: boolean;
  };
  connected: boolean;
  verifyError: string | null;
  connection: {
    status: "connected" | "expired" | "disconnected" | "error";
    email: string | null;
    scopes: string[];
    expiresAt: string | null;
    updatedAt: string | null;
  };
};

function extractEmailAddress(fromHeader: string): string {
  const match = fromHeader.match(/<([^>]+)>/);
  return (match ? match[1] : fromHeader).trim();
}

export default function GmailWorkspace() {
  return (
    <JarvisHudShell activeTab="gmail">
      {() => <GmailWorkspaceBody />}
    </JarvisHudShell>
  );
}

function GmailWorkspaceBody() {
  const [statusData, setStatusData] = useState<GmailStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [disconnecting, setDisconnecting] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [selectedMessage, setSelectedMessage] = useState<GmailMessageDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [composeTo, setComposeTo] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);

  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const loadStatus = useCallback(async (verify = false) => {
    setLoadingStatus(true);
    try {
      const res = await fetch(
        `/api/integrations/gmail/status${verify ? "?verify=1" : ""}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load Gmail status.");
      setStatusData(data as GmailStatusResponse);
      if (data.verifyError) {
        setError(data.verifyError);
      }
      return data as GmailStatusResponse;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Gmail status.");
      return null;
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const loadMessages = useCallback(async (query = "") => {
    setLoadingMessages(true);
    setError("");
    try {
      const params = new URLSearchParams({ maxResults: "15" });
      if (query.trim()) params.set("q", query.trim());
      const res = await fetch(`/api/integrations/gmail/messages?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load Gmail messages.");
      setMessages(data.messages || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Gmail messages.");
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const gmailParam = params.get("gmail");
      if (gmailParam === "connected") {
        setSuccessMessage("Gmail connected successfully via Google OAuth 2.0.");
      } else if (gmailParam === "not_configured") {
        setError("Google OAuth credentials are not configured in .env.local yet.");
      } else if (gmailParam === "error") {
        const reason = params.get("reason") || "authorization_failed";
        setError(`Gmail authorization failed (${reason}).`);
      }
      if (gmailParam) {
        params.delete("gmail");
        params.delete("reason");
        const cleanUrl = `${window.location.pathname}${
          params.toString() ? `?${params.toString()}` : ""
        }`;
        window.history.replaceState({}, "", cleanUrl);
      }
    }

    void loadStatus(true).then((st) => {
      if (st?.connected && st.permissions.can_use && st.installStatus !== "disabled") {
        void loadMessages("");
      }
    });
  }, [loadStatus, loadMessages]);

  async function openMessage(messageId: string) {
    setLoadingDetail(true);
    setError("");
    try {
      const res = await fetch(
        `/api/integrations/gmail/messages/${encodeURIComponent(messageId)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to read email.");
      setSelectedMessage(data.message as GmailMessageDetail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to read email.");
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleSaveDraft() {
    if (savingDraft || sendingEmail) return;
    setError("");
    setSuccessMessage("");
    setSavingDraft(true);
    try {
      const res = await fetch("/api/integrations/gmail/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: composeTo.trim(),
          subject: composeSubject.trim(),
          body: composeBody,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to save Gmail draft.");
      setSuccessMessage(data.message || "Draft saved to your Gmail account.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save Gmail draft.");
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleConfirmedSend() {
    if (sendingEmail || savingDraft) return;
    setError("");
    setSuccessMessage("");
    setSendingEmail(true);
    try {
      const res = await fetch("/api/integrations/gmail/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to: composeTo.trim(),
          subject: composeSubject.trim(),
          body: composeBody,
          confirmed: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to send email.");
      setSuccessMessage(data.message || "Email sent.");
      setConfirmSendOpen(false);
      setComposeTo("");
      setComposeSubject("");
      setComposeBody("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send email.");
      setConfirmSendOpen(false);
    } finally {
      setSendingEmail(false);
    }
  }

  async function handleDisconnect() {
    if (disconnecting) return;
    setError("");
    setSuccessMessage("");
    setDisconnecting(true);
    try {
      const res = await fetch("/api/integrations/gmail/disconnect", {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to disconnect Gmail.");
      setSuccessMessage(data.message || "Gmail disconnected.");
      setMessages([]);
      setSelectedMessage(null);
      await loadStatus(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to disconnect Gmail.");
    } finally {
      setDisconnecting(false);
    }
  }

  const isConnected = statusData?.connected && statusData.installStatus !== "disabled";

  return (
    <>
      <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-4 sm:py-5 md:px-6">
        <div className="mx-auto max-w-[1520px] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm dark:border-cyan-500/20 dark:bg-[#081226]/90 dark:shadow-none">
            <div className="min-w-0">
              <h1 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-cyan-200">
                Gmail Workspace
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Google OAuth 2.0 · Read, search, draft, and send emails
              </p>
            </div>

            <button
              type="button"
              onClick={() => void loadStatus(true)}
              disabled={loadingStatus}
              aria-label="Refresh Gmail connection"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-cyan-500/25 dark:bg-white/[0.04] dark:text-cyan-300 dark:hover:bg-cyan-500/15"
            >
              <RefreshCw size={13} className={loadingStatus ? "animate-spin" : ""} />
              <span>Refresh</span>
            </button>
          </div>
          {error && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-red-500/25 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-300"
              >
                <AlertTriangle size={16} className="shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 size={16} className="shrink-0" />
                <span>{successMessage}</span>
              </div>
            )}

            {/* Connection Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#10182b] dark:shadow-none">
              {loadingStatus && !statusData ? (
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <LoaderCircle size={15} className="animate-spin" />
                  Checking Gmail OAuth status…
                </div>
              ) : !statusData?.configured ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-300">
                    <AlertTriangle size={17} />
                    <span>Google OAuth credentials not configured</span>
                  </div>
                  <p className="text-xs leading-5 text-slate-600 dark:text-slate-300">
                    Add <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> to{" "}
                    <code>.env.local</code>, add this Authorized Redirect URI in Google Cloud Console, and restart the server:
                  </p>
                  <div className="break-all rounded-xl bg-slate-100 px-3 py-2 font-mono text-xs text-slate-800 dark:bg-[#141e32] dark:text-slate-200">
                    {statusData?.redirectUri || "http://localhost:3000/api/integrations/gmail/callback"}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3.5">
                    <div className="rounded-xl bg-rose-500/15 p-3 text-rose-600 dark:text-rose-300">
                      <Mail size={22} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">
                          {statusData.connection.email || "Gmail Account"}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium uppercase ${
                            statusData.connected
                              ? "border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                              : statusData.connection.status === "expired" ||
                                statusData.connection.status === "error"
                              ? "border border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                              : "border border-slate-200 bg-slate-100 text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-400"
                          }`}
                        >
                          {statusData.connection.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {statusData.connected
                          ? "Connected via Google OAuth 2.0 (tokens encrypted in MySQL)."
                          : statusData.connection.status === "expired"
                          ? "Authorization expired or revoked. Please reconnect Gmail."
                          : "Connect your Google account to read, search, draft, and send emails."}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        window.location.assign("/api/integrations/gmail/connect?returnTo=/gmail")
                      }
                      disabled={!statusData.permissions.can_connect && !statusData.permissions.can_manage}
                      className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-45"
                    >
                      <ExternalLink size={14} />
                      <span>{statusData.connected ? "Reconnect Gmail" : "Connect Gmail"}</span>
                    </button>

                    {statusData.connection.status !== "disconnected" && (
                      <button
                        type="button"
                        onClick={handleDisconnect}
                        disabled={disconnecting}
                        className="flex items-center gap-1.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-500/20 disabled:opacity-50 dark:text-red-300"
                      >
                        {disconnecting ? (
                          <LoaderCircle size={14} className="animate-spin" />
                        ) : (
                          <Unlink size={14} />
                        )}
                        <span>Disconnect &amp; Revoke</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {statusData?.installStatus === "disabled" && (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-200">
                Gmail is currently disabled in{" "}
                <Link href="/my-plugins" className="font-semibold underline">
                  My Plugins
                </Link>
                . Enable it to use Gmail actions.
              </div>
            )}

            {isConnected && (
              <div className="grid gap-6 lg:grid-cols-12">
                {/* Search + Message List */}
                <div className="space-y-4 lg:col-span-5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void loadMessages(searchQuery);
                    }}
                    className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm dark:border-white/10 dark:bg-[#10182b] dark:shadow-none"
                  >
                    <Search size={16} className="ml-2 shrink-0 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search Gmail (e.g. from:airbnb, invoice)"
                      className="h-9 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
                    />
                    <button
                      type="submit"
                      disabled={loadingMessages}
                      className="rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                    >
                      {loadingMessages ? "Searching…" : "Search"}
                    </button>
                  </form>

                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#10182b] dark:shadow-none">
                    <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 text-xs font-semibold dark:border-white/10">
                      <span className="flex items-center gap-2">
                        <Inbox size={15} className="text-blue-500" />
                        <span>Messages ({messages.length})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadMessages(searchQuery)}
                        className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-300"
                      >
                        Refresh
                      </button>
                    </div>

                    <div className="max-h-[460px] divide-y divide-slate-200 overflow-y-auto dark:divide-white/10">
                      {loadingMessages ? (
                        <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
                          <LoaderCircle size={15} className="animate-spin" />
                          Loading messages…
                        </div>
                      ) : messages.length === 0 ? (
                        <div className="py-10 text-center text-xs text-slate-500">
                          No messages matched your query.
                        </div>
                      ) : (
                        messages.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => void openMessage(m.id)}
                            className={`block w-full px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-white/[0.04] ${
                              selectedMessage?.id === m.id
                                ? "bg-blue-50/70 dark:bg-blue-600/15"
                                : ""
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                                {m.from}
                              </span>
                              {m.unread && (
                                <span className="h-2 w-2 shrink-0 rounded-full bg-blue-500" />
                              )}
                            </div>
                            <div className="mt-0.5 truncate text-xs font-medium text-slate-700 dark:text-slate-300">
                              {m.subject}
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                              {m.snippet}
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* Right column: Email Reader + Compose Draft/Send */}
                <div className="space-y-6 lg:col-span-7">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#10182b] dark:shadow-none">
                    {loadingDetail ? (
                      <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500">
                        <LoaderCircle size={16} className="animate-spin" />
                        Loading email content…
                      </div>
                    ) : !selectedMessage ? (
                      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                        Select a message on the left to read its full content.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-white/10">
                          <div className="min-w-0">
                            <h2 className="text-base font-semibold">{selectedMessage.subject}</h2>
                            <div className="mt-1 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                              <div>From: {selectedMessage.from}</div>
                              {selectedMessage.to && <div>To: {selectedMessage.to}</div>}
                              {selectedMessage.date && <div>Date: {selectedMessage.date}</div>}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setComposeTo(extractEmailAddress(selectedMessage.from));
                              setComposeSubject(
                                selectedMessage.subject.startsWith("Re:")
                                  ? selectedMessage.subject
                                  : `Re: ${selectedMessage.subject}`
                              );
                            }}
                            className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
                          >
                            <Reply size={13} />
                            <span>Reply</span>
                          </button>
                        </div>

                        {selectedMessage.attachments.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {selectedMessage.attachments.map((att, idx) => (
                              <span
                                key={`${att.filename}-${idx}`}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 dark:border-white/10 dark:bg-[#141e32] dark:text-slate-300"
                              >
                                <Paperclip size={12} />
                                {att.filename}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-6 text-slate-800 dark:border-white/10 dark:bg-[#141e32] dark:text-slate-200">
                          {selectedMessage.textBody || "(Empty message body)"}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Compose Draft / Send */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#10182b] dark:shadow-none">
                    <h2 className="mb-4 text-sm font-semibold">Compose Draft or Email</h2>
                    <div className="space-y-3">
                      <div>
                        <label htmlFor="gmail-to" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          To
                        </label>
                        <input
                          id="gmail-to"
                          type="email"
                          value={composeTo}
                          onChange={(e) => setComposeTo(e.target.value)}
                          placeholder="guest@example.com"
                          className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none focus:border-blue-500/60 dark:border-white/10 dark:bg-[#141e32]"
                        />
                      </div>

                      <div>
                        <label htmlFor="gmail-subject" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Subject
                        </label>
                        <input
                          id="gmail-subject"
                          type="text"
                          value={composeSubject}
                          onChange={(e) => setComposeSubject(e.target.value)}
                          placeholder="Reservation details"
                          maxLength={250}
                          className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs outline-none focus:border-blue-500/60 dark:border-white/10 dark:bg-[#141e32]"
                        />
                      </div>

                      <div>
                        <label htmlFor="gmail-body" className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Message
                        </label>
                        <textarea
                          id="gmail-body"
                          rows={5}
                          value={composeBody}
                          onChange={(e) => setComposeBody(e.target.value)}
                          placeholder="Write your message…"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-6 outline-none focus:border-blue-500/60 dark:border-white/10 dark:bg-[#141e32]"
                        />
                      </div>

                      <div className="flex flex-wrap justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleSaveDraft()}
                          disabled={
                            savingDraft ||
                            sendingEmail ||
                            !composeTo.trim() ||
                            !composeSubject.trim() ||
                            !composeBody.trim()
                          }
                          className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
                        >
                          {savingDraft ? (
                            <LoaderCircle size={14} className="animate-spin" />
                          ) : (
                            <FileText size={14} />
                          )}
                          <span>Save Draft</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setConfirmSendOpen(true)}
                          disabled={
                            savingDraft ||
                            sendingEmail ||
                            !composeTo.trim() ||
                            !composeSubject.trim() ||
                            !composeBody.trim()
                          }
                          className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-45"
                        >
                          <Send size={14} />
                          <span>Send Email…</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

      {confirmSendOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 dark:bg-black/70">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#10182b] dark:text-slate-100">
            <h2 className="text-base font-semibold">Confirm Sending Email</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Please review the recipient and subject before sending from{" "}
              <strong>{statusData?.connection.email}</strong>.
            </p>

            <div className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-white/10 dark:bg-[#141e32]">
              <div>
                <span className="font-semibold">To:</span> {composeTo}
              </div>
              <div>
                <span className="font-semibold">Subject:</span> {composeSubject}
              </div>
              <div className="max-h-32 overflow-y-auto whitespace-pre-wrap border-t border-slate-200 pt-2 text-slate-600 dark:border-white/10 dark:text-slate-300">
                {composeBody}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSendOpen(false)}
                disabled={sendingEmail}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmedSend()}
                disabled={sendingEmail}
                className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {sendingEmail ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <Send size={14} />
                )}
                <span>Confirm &amp; Send</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
