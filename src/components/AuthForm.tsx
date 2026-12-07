"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, Eye, EyeOff, LoaderCircle, Lock, User } from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";

const REMEMBER_STORAGE_KEY = "zap_ai_remembered_login_id";

export type AuthUser = {
  id: number;
  login_id?: string | null;
  name: string;
  email: string | null;
  role: string;
};

interface AuthFormProps {
  onSuccess?: (user: AuthUser) => void;
}

export default function AuthForm({ onSuccess }: AuthFormProps) {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_STORAGE_KEY);
      if (saved) {
        setIdentifier(saved);
        setRememberMe(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    const trimmedIdentifier = identifier.trim();

    if (!trimmedIdentifier || !password) {
      setError("Login ID and password are required.");
      return;
    }

    setError("");
    setSubmitting(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: trimmedIdentifier, password, rememberMe }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Invalid login ID or password.");
      }

      try {
        if (rememberMe) {
          window.localStorage.setItem(REMEMBER_STORAGE_KEY, trimmedIdentifier);
        } else {
          window.localStorage.removeItem(REMEMBER_STORAGE_KEY);
        }
      } catch {
        // Ignore storage access errors
      }

      if (onSuccess && data.user) {
        onSuccess(data.user);
      } else {
        router.push("/");
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to log in. Please try again.");
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-8 text-slate-900 dark:bg-[#0b1020] dark:text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-xl shadow-slate-200/70 dark:border-white/10 dark:bg-[#10182b] dark:shadow-2xl dark:shadow-black/40">
        <div className="mb-7 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-blue-600 p-2.5 text-white">
              <Bot size={24} />
            </div>
            <div>
              <div className="text-lg font-bold tracking-wide">ZAP AI</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Work Assistant</div>
            </div>
          </div>
          <ThemeToggle />
        </div>

        <h1 className="text-xl font-semibold tracking-tight">Welcome back</h1>
        <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
          Sign in with your login ID or username and password.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs leading-5 text-red-700 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="auth-identifier" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Login ID or Username
            </label>
            <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 focus-within:border-blue-500/60 dark:border-white/10 dark:bg-[#141e32]">
              <User size={16} className="shrink-0 text-slate-400 dark:text-slate-500" />
              <input
                id="auth-identifier"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="e.g. Admin1, Manager1, Staff1"
                autoComplete="username"
                maxLength={190}
                required
                className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Password
            </label>
            <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 focus-within:border-blue-500/60 dark:border-white/10 dark:bg-[#141e32]">
              <Lock size={16} className="shrink-0 text-slate-400 dark:text-slate-500" />
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete="current-password"
                maxLength={72}
                required
                className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <label
            htmlFor="auth-remember"
            className="flex cursor-pointer items-center gap-2.5 select-none text-xs text-slate-600 dark:text-slate-300"
          >
            <input
              id="auth-remember"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="h-4 w-4 rounded border border-slate-300 bg-white accent-blue-600 dark:border-white/20 dark:bg-[#141e32]"
            />
            <span>Remember me</span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting && <LoaderCircle size={17} className="animate-spin" />}
            Sign in
          </button>
        </form>
      </div>
    </div>
  );
}
