"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Home as HomeIcon,
  Info,
  LoaderCircle,
  Mail,
  MessageSquare,
  Plug,
  Power,
  Puzzle,
  RefreshCw,
  Search,
  ShieldAlert,
  Store,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import type { AuthUser } from "@/components/AuthForm";
import JarvisHudShell from "@/components/JarvisHudShell";
import type { PluginDashboardSummary, PluginItem } from "@/lib/plugins";

type WorkspaceMode = "marketplace" | "my-plugins";

interface PluginWorkspaceProps {
  mode: WorkspaceMode;
}

const PLUGIN_ICON_MAP = {
  gmail: { Icon: Mail, color: "bg-rose-500/15 text-rose-600 dark:text-rose-300" },
  "google-calendar": { Icon: Calendar, color: "bg-sky-500/15 text-sky-600 dark:text-sky-300" },
  slack: { Icon: MessageSquare, color: "bg-violet-500/15 text-violet-600 dark:text-violet-300" },
  airbnb: { Icon: HomeIcon, color: "bg-amber-500/15 text-amber-600 dark:text-amber-300" },
  "google-drive": { Icon: FolderOpen, color: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300" },
} as const;

function getPluginVisual(slug: string) {
  return (
    PLUGIN_ICON_MAP[slug as keyof typeof PLUGIN_ICON_MAP] ?? {
      Icon: Puzzle,
      color: "bg-blue-500/15 text-blue-600 dark:text-blue-300",
    }
  );
}

export default function PluginWorkspace({ mode }: PluginWorkspaceProps) {
  return (
    <JarvisHudShell activeTab={mode === "marketplace" ? "marketplace" : "my-plugins"}>
      {(user) => <PluginWorkspaceBody mode={mode} user={user} />}
    </JarvisHudShell>
  );
}

function PluginWorkspaceBody({ mode, user }: { mode: WorkspaceMode; user: AuthUser }) {
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [summary, setSummary] = useState<PluginDashboardSummary>({
    totalAvailable: 0,
    installedCount: 0,
    connectedCount: 0,
    disconnectedCount: 0,
  });
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyPluginId, setBusyPluginId] = useState<number | null>(null);

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [oauthNotice, setOauthNotice] = useState<{
    pluginName: string;
    message: string;
    connectionStatus: string;
    redirectUri?: string;
  } | null>(null);

  const loadPlugins = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/plugins");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to load plugins.");
      setPlugins(data.plugins || []);
      setSummary(
        data.summary || {
          totalAvailable: 0,
          installedCount: 0,
          connectedCount: 0,
          disconnectedCount: 0,
        }
      );
      setCategories(data.categories || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load plugins.");
    } finally {
      setLoading(false);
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
    void loadPlugins();
  }, [loadPlugins]);

  const filteredPlugins = useMemo(() => {
    const query = search.trim().toLowerCase();
    return plugins.filter((p) => {
      if (mode === "my-plugins" && !p.installed) return false;
      if (selectedCategory !== "All" && p.category !== selectedCategory) return false;
      if (query) {
        const text = `${p.name} ${p.description || ""} ${p.category} ${p.slug}`.toLowerCase();
        if (!text.includes(query)) return false;
      }
      return true;
    });
  }, [plugins, mode, selectedCategory, search]);

  async function handleInstall(plugin: PluginItem) {
    if (busyPluginId !== null) return;
    setError("");
    setSuccessMessage("");
    setBusyPluginId(plugin.id);
    try {
      const res = await fetch("/api/plugins/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pluginId: plugin.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to install plugin.");
      setSuccessMessage(data.message || `${plugin.name} installed.`);
      await loadPlugins();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to install plugin.");
    } finally {
      setBusyPluginId(null);
    }
  }

  async function handleToggle(plugin: PluginItem) {
    if (busyPluginId !== null) return;
    const nextStatus = plugin.install_status === "disabled" ? "enabled" : "disabled";
    setError("");
    setSuccessMessage("");
    setBusyPluginId(plugin.id);
    try {
      const res = await fetch(`/api/plugins/${plugin.id}/toggle`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to update plugin status.");
      setSuccessMessage(data.message || `${plugin.name} ${nextStatus}.`);
      await loadPlugins();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update plugin status.");
    } finally {
      setBusyPluginId(null);
    }
  }

  async function handleRemove(plugin: PluginItem) {
    if (busyPluginId !== null) return;
    setError("");
    setSuccessMessage("");
    setBusyPluginId(plugin.id);
    try {
      const res = await fetch(`/api/plugins/${plugin.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to remove plugin.");
      setSuccessMessage(data.message || `${plugin.name} removed.`);
      await loadPlugins();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to remove plugin.");
    } finally {
      setBusyPluginId(null);
    }
  }

  async function handleConnectClick(plugin: PluginItem) {
    if (busyPluginId !== null) return;
    setError("");
    setSuccessMessage("");
    setBusyPluginId(plugin.id);
    try {
      const res = await fetch(`/api/plugins/${plugin.id}/status`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to check plugin status.");

      if (data.oauthReady && data.connectUrl) {
        const returnTo = mode === "my-plugins" ? "/my-plugins" : "/plugins";
        window.location.assign(
          `${data.connectUrl}?returnTo=${encodeURIComponent(returnTo)}`
        );
        return;
      }

      setOauthNotice({
        pluginName: plugin.name,
        message:
          data.notice ||
          `OAuth integration for ${plugin.name} will be implemented in a later phase.`,
        connectionStatus: data.connection?.status || "disconnected",
        redirectUri: data.redirectUri,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to check plugin status.");
    } finally {
      setBusyPluginId(null);
    }
  }

  async function handleDisconnect(plugin: PluginItem) {
    if (busyPluginId !== null) return;
    setError("");
    setSuccessMessage("");
    setBusyPluginId(plugin.id);
    try {
      const res = await fetch(`/api/plugins/${plugin.id}/disconnect`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to disconnect plugin.");
      setSuccessMessage(data.message || `${plugin.name} disconnected.`);
      await loadPlugins();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to disconnect plugin.");
    } finally {
      setBusyPluginId(null);
    }
  }

  return (
    <>
      <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-4 sm:py-5 md:px-6">
        <div className="mx-auto max-w-[1520px] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3.5 shadow-sm dark:border-cyan-500/20 dark:bg-[#081226]/90 dark:shadow-none">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-cyan-200">
                  {mode === "marketplace" ? "Plugin Marketplace" : "My Plugins"}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-cyan-700 dark:text-cyan-300">
                  <ShieldAlert size={11} />
                  {user.role} access
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {mode === "marketplace"
                  ? "Browse and install ZAP AI workspace integrations."
                  : "Manage installed plugins and integration connections."}{" "}
                {user.role === "admin" || user.role === "manager"
                  ? "You can install, enable, disable, and remove integrations."
                  : "Staff can view integration status; installation requires Admin or Manager."}
              </p>
            </div>

            <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
              <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-cyan-500/20 dark:bg-[#0c1b36]">
                <Link
                  href="/plugins"
                  className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                    mode === "marketplace"
                      ? "bg-white text-slate-900 shadow-sm dark:bg-cyan-500/20 dark:text-cyan-200"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  Marketplace
                </Link>
                <Link
                  href="/my-plugins"
                  className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                    mode === "my-plugins"
                      ? "bg-white text-slate-900 shadow-sm dark:bg-cyan-500/20 dark:text-cyan-200"
                      : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                  }`}
                >
                  My Plugins ({summary.installedCount})
                </Link>
              </div>

              <button
                type="button"
                onClick={() => void loadPlugins()}
                disabled={loading}
                aria-label="Refresh plugins"
                className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 dark:border-cyan-500/25 dark:bg-white/[0.04] dark:text-cyan-300 dark:hover:bg-cyan-500/15"
              >
                <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              </button>
            </div>
          </div>

          {/* Integrations Dashboard Summary Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-cyan-500/20 dark:bg-[#081226]/90 dark:shadow-none">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Total Available Plugins
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-2xl font-bold">{summary.totalAvailable}</span>
                  <span className="rounded-md bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-300">
                    Catalog
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#10182b] dark:shadow-none">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Installed Plugins
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-2xl font-bold">{summary.installedCount}</span>
                  <span className="rounded-md bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-300">
                    Active workspace
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#10182b] dark:shadow-none">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Connected Integrations
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                    {summary.connectedCount}
                  </span>
                  <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    OAuth active
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#10182b] dark:shadow-none">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Disconnected Integrations
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="text-2xl font-bold">{summary.disconnectedCount}</span>
                  <span className="rounded-md bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-white/10 dark:text-slate-300">
                    Pending OAuth
                  </span>
                </div>
              </div>
            </div>

            {/* Search & Category Filter */}
            <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between dark:border-white/10 dark:bg-[#10182b] dark:shadow-none">
              <div className="flex flex-1 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 focus-within:border-blue-500/60 dark:border-white/10 dark:bg-[#141e32]">
                <Search size={16} className="shrink-0 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search plugins by name, category, or description…"
                  className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {["All", ...categories].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                      selectedCategory === cat
                        ? "bg-blue-600 text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:bg-white/[0.08]"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/25 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-300"
              >
                {error}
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

            {loading ? (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-52 animate-pulse rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#10182b]"
                  />
                ))}
              </div>
            ) : filteredPlugins.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm dark:border-white/10 dark:bg-[#10182b] dark:shadow-none">
                <Puzzle size={30} className="mx-auto mb-3 text-slate-400" />
                <h2 className="text-base font-semibold">
                  {mode === "my-plugins" ? "No installed plugins yet" : "No matching plugins found"}
                </h2>
                <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-slate-500 dark:text-slate-400">
                  {mode === "my-plugins"
                    ? "Install integrations from the Plugin Marketplace to manage and configure them here."
                    : "Try clearing your search term or switching the category filter."}
                </p>
                {mode === "my-plugins" && (
                  <Link
                    href="/plugins"
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
                  >
                    <Store size={14} />
                    <span>Open Plugin Marketplace</span>
                  </Link>
                )}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {filteredPlugins.map((plugin) => {
                  const { Icon, color } = getPluginVisual(plugin.slug);
                  const isBusy = busyPluginId === plugin.id;
                  const isConnected = plugin.connection_status === "connected";
                  const isEnabled = plugin.install_status === "enabled";

                  return (
                    <article
                      key={plugin.id}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-400/50 dark:border-white/10 dark:bg-[#10182b] dark:shadow-none dark:hover:border-blue-400/40"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div className={`rounded-xl p-2.5 ${color}`}>
                              <Icon size={20} />
                            </div>
                            <div>
                              <h2 className="text-sm font-semibold">{plugin.name}</h2>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                {plugin.category}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-col items-end gap-1">
                            {plugin.plugin_status === "coming_soon" && (
                              <span className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                Coming soon
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                                isConnected
                                  ? "border border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                  : "border border-slate-200 bg-slate-100 text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-400"
                              }`}
                            >
                              {isConnected ? "Connected" : "Disconnected"}
                            </span>
                          </div>
                        </div>

                        <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-300">
                          {plugin.description || "Integration for ZAP AI Assistant."}
                        </p>
                        {plugin.connection_name && isConnected && (
                          <p className="mt-2 truncate text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            Connected as {plugin.connection_name}
                          </p>
                        )}
                      </div>

                      <div className="mt-5 border-t border-slate-200 pt-4 dark:border-white/10">
                        <div className="mb-3 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>
                            Status:{" "}
                            <strong className="font-medium text-slate-700 dark:text-slate-200">
                              {plugin.installed
                                ? isEnabled
                                  ? "Enabled"
                                  : "Disabled"
                                : "Not installed"}
                            </strong>
                          </span>
                          <span className="uppercase">{plugin.auth_type}</span>
                        </div>

                        {mode === "marketplace" ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {!plugin.installed ? (
                              <button
                                type="button"
                                onClick={() => void handleInstall(plugin)}
                                disabled={
                                  isBusy ||
                                  plugin.plugin_status !== "available" ||
                                  !plugin.permissions.can_install
                                }
                                title={
                                  !plugin.permissions.can_install
                                    ? "Only Admin or Manager can install plugins"
                                    : plugin.plugin_status !== "available"
                                    ? "Coming soon"
                                    : `Install ${plugin.name}`
                                }
                                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45"
                              >
                                {isBusy && <LoaderCircle size={13} className="animate-spin" />}
                                <span>
                                  {plugin.plugin_status === "coming_soon"
                                    ? "Coming soon"
                                    : !plugin.permissions.can_install
                                    ? "Admin/Manager only"
                                    : "Install"}
                                </span>
                              </button>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 size={13} />
                                Installed
                              </span>
                            )}

                            {isConnected && plugin.slug === "gmail" ? (
                              <>
                                <Link
                                  href="/gmail"
                                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
                                >
                                  <ExternalLink size={13} />
                                  <span>Open Gmail</span>
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => void handleDisconnect(plugin)}
                                  disabled={isBusy}
                                  className="flex items-center justify-center gap-1 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-700 transition hover:bg-red-500/20 disabled:opacity-45 dark:text-red-300"
                                >
                                  <Unlink size={13} />
                                  <span>Disconnect</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleConnectClick(plugin)}
                                disabled={isBusy || plugin.plugin_status !== "available"}
                                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
                              >
                                <Plug size={13} />
                                <span>Connect</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleToggle(plugin)}
                              disabled={isBusy || !plugin.permissions.can_install}
                              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-45 ${
                                isEnabled
                                  ? "border-amber-500/30 bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
                                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                              }`}
                            >
                              <Power size={13} />
                              <span>{isEnabled ? "Disable" : "Enable"}</span>
                            </button>

                            {isConnected ? (
                              <>
                                {plugin.slug === "gmail" && (
                                  <Link
                                    href="/gmail"
                                    className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
                                  >
                                    <ExternalLink size={13} />
                                    <span>Open</span>
                                  </Link>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void handleDisconnect(plugin)}
                                  disabled={isBusy}
                                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-700 transition hover:bg-red-500/20 disabled:opacity-45 dark:text-red-300"
                                >
                                  <Unlink size={13} />
                                  <span>Disconnect</span>
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handleConnectClick(plugin)}
                                disabled={isBusy}
                                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
                              >
                                <Plug size={13} />
                                <span>Connect</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => void handleRemove(plugin)}
                              disabled={isBusy || !plugin.permissions.can_install}
                              aria-label={`Remove ${plugin.name}`}
                              title={
                                plugin.permissions.can_install
                                  ? `Remove ${plugin.name}`
                                  : "Only Admin or Manager can remove plugins"
                              }
                              className="rounded-xl border border-slate-200 p-2 text-slate-500 transition hover:border-red-400/40 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:text-slate-400 dark:hover:bg-red-500/10 dark:hover:text-red-300"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>

      {oauthNotice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 dark:bg-black/70">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#10182b] dark:text-slate-100">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="rounded-xl bg-blue-500/15 p-2 text-blue-600 dark:text-blue-300">
                  <Info size={18} />
                </div>
                <h2 className="text-base font-semibold">{oauthNotice.pluginName} Connection</h2>
              </div>
              <button
                type="button"
                onClick={() => setOauthNotice(null)}
                aria-label="Close notice"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/5"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mb-3 text-xs text-slate-500 dark:text-slate-400">
              Current status:{" "}
              <span className="font-semibold uppercase text-slate-700 dark:text-slate-200">
                {oauthNotice.connectionStatus}
              </span>
            </div>

            <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3.5 text-xs leading-5 text-amber-800 dark:text-amber-200">
              {oauthNotice.message}
            </p>

            {oauthNotice.redirectUri && (
              <div className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                <div className="font-medium">Authorized Redirect URI for Google Cloud Console:</div>
                <div className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-mono text-[11px] text-slate-800 dark:bg-[#141e32] dark:text-slate-200">
                  {oauthNotice.redirectUri}
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setOauthNotice(null)}
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
