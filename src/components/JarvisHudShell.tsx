"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AudioLines, LoaderCircle, LogOut, UserCheck } from "lucide-react";
import AuthForm, { type AuthUser } from "@/components/AuthForm";
import { ThemeToggle } from "@/components/ThemeToggle";

export type HudTab =
  | "command-center"
  | "ai-chat"
  | "marketplace"
  | "my-plugins"
  | "gmail";

interface JarvisHudShellProps {
  activeTab: HudTab;
  systemOperational?: boolean;
  onBeforeLogout?: () => void;
  children: (user: AuthUser) => React.ReactNode;
}

const HUD_TABS: Array<{ id: HudTab; label: string; href: string }> = [
  { id: "command-center", label: "COMMAND CENTER", href: "/" },
  { id: "ai-chat", label: "AI CHAT", href: "/chat" },
  { id: "marketplace", label: "MARKETPLACE", href: "/plugins" },
  { id: "my-plugins", label: "MY PLUGINS", href: "/my-plugins" },
  { id: "gmail", label: "GMAIL", href: "/gmail" },
];

export default function JarvisHudShell({
  activeTab,
  systemOperational,
  onBeforeLogout,
  children,
}: JarvisHudShellProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [clockText, setClockText] = useState("");
  const [dateText, setDateText] = useState("");
  const [healthOk, setHealthOk] = useState<boolean>(true);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockText(
        now.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
      setDateText(
        now.toLocaleDateString([], {
          weekday: "long",
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        return data.authenticated ? (data.user as AuthUser) : null;
      })
      .then((currentUser) => {
        if (active) setUser(currentUser);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user || systemOperational !== undefined) return;
    let active = true;
    fetch("/api/jarvis/overview")
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((data) => {
        if (!active || !data?.system) return;
        setHealthOk(
          Boolean(data.system.mysqlConnected) && Boolean(data.system.geminiConfigured)
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, systemOperational]);

  async function handleLogout() {
    if (loggingOut) return;
    onBeforeLogout?.();
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      setLoggingOut(false);
    }
  }

  if (!authChecked) {
    return (
      <main className="flex h-dvh items-center justify-center bg-slate-50 text-slate-600 dark:bg-[#050b18] dark:text-cyan-200">
        <div className="flex items-center gap-2.5 text-sm">
          <LoaderCircle size={18} className="animate-spin text-cyan-500" />
          Initializing J.A.R.V.I.S. Command Center…
        </div>
      </main>
    );
  }

  if (!user) {
    return <AuthForm onSuccess={(loggedInUser) => setUser(loggedInUser)} />;
  }

  const isOperational =
    systemOperational !== undefined ? systemOperational : healthOk;

  return (
    <div className="flex min-h-dvh flex-col bg-slate-100 text-slate-900 dark:bg-[#050b18] dark:text-slate-100">
      <header className="sticky top-0 z-30 shrink-0 border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur-md md:px-6 dark:border-cyan-500/20 dark:bg-[#071024]/90">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-cyan-500/40 bg-cyan-500/10 text-cyan-600 shadow-[0_0_18px_rgba(34,211,238,0.22)] dark:text-cyan-300">
              <AudioLines size={20} />
            </div>
            <div>
              <div className="text-sm font-bold tracking-[0.2em] text-slate-900 dark:text-cyan-100">
                J.A.R.V.I.S.{" "}
                <span className="text-[10px] font-medium tracking-normal text-cyan-600 dark:text-cyan-400">
                  COMMAND CENTER
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {dateText || "ZAP AI Operations"} · {clockText || "--:--:--"}
              </div>
            </div>
          </Link>

          <nav className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs dark:border-cyan-500/20 dark:bg-[#0b1730]">
            {HUD_TABS.map((tab) => {
              const isActive = tab.id === activeTab;
              return (
                <Link
                  key={tab.id}
                  href={tab.href}
                  className={`rounded-lg px-3 py-1.5 transition ${
                    isActive
                      ? "bg-white font-semibold text-cyan-700 shadow-sm dark:bg-cyan-500/20 dark:text-cyan-200"
                      : "font-medium text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                  }`}
                >
                  {tab.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <div
              className={`hidden items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold xl:flex ${
                isOperational
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isOperational ? "animate-pulse bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {isOperational ? "ALL SYSTEMS OPERATIONAL" : "CHECK CONFIG"}
            </div>

            <div className="hidden items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs sm:flex dark:border-cyan-500/20 dark:bg-[#0b1730]">
              <UserCheck size={14} className="text-cyan-600 dark:text-cyan-400" />
              <span className="font-medium">{user.name}</span>
              <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-blue-700 dark:text-blue-300">
                {user.role}
              </span>
            </div>

            <ThemeToggle />

            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              aria-label="Log out"
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-red-400/40 hover:text-red-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:text-red-300"
            >
              <LogOut size={14} />
              <span className="hidden md:inline">Log out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 flex-col">{children(user)}</div>
    </div>
  );
}
