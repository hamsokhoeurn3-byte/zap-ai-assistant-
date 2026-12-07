"use client";

import { useState } from "react";
import { LoaderCircle, Plus, Trash2, UserPlus, Users, X } from "lucide-react";

export type GroupSummary = {
  id: number;
  name: string;
  description: string | null;
  created_by: number;
  created_at: string;
  member_count: number;
};

export type DirectoryUser = {
  id: number;
  login_id: string | null;
  name: string;
  role: string;
};

export type GroupMember = DirectoryUser & {
  joined_at: string;
};

interface CreateGroupModalProps {
  currentUserId: number;
  users: DirectoryUser[];
  onClose: () => void;
  onCreated: (group: GroupSummary) => void;
}

export function CreateGroupModal({
  currentUserId,
  users,
  onClose,
  onCreated,
}: CreateGroupModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function toggleUser(userId: number) {
    setSelectedIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Group name is required.");
      return;
    }

    setError("");
    setSubmitting(true);
    try {
      const response = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          description: description.trim(),
          memberIds: selectedIds,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create group.");
      onCreated(data.group);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create group.");
      setSubmitting(false);
    }
  }

  const otherUsers = users.filter((u) => u.id !== currentUserId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 dark:bg-black/70">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#10182b] dark:text-slate-100">
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-blue-500/15 p-2 text-blue-600 dark:bg-blue-600/20 dark:text-blue-300">
              <Users size={18} />
            </div>
            <h2 className="text-base font-semibold">Create new group</h2>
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

        {error && (
          <div role="alert" className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="group-name" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Group name
            </label>
            <input
              id="group-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Front Desk Operations"
              maxLength={150}
              required
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none placeholder:text-slate-400 focus:border-blue-500/60 dark:border-white/10 dark:bg-[#141e32] dark:placeholder:text-slate-500"
            />
          </div>

          <div>
            <label htmlFor="group-desc" className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Description (optional)
            </label>
            <input
              id="group-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this group collaborates on"
              maxLength={1000}
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm outline-none placeholder:text-slate-400 focus:border-blue-500/60 dark:border-white/10 dark:bg-[#141e32] dark:placeholder:text-slate-500"
            />
          </div>

          <div>
            <div className="mb-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
              Add members (you are added automatically)
            </div>
            <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-white/10 dark:bg-[#141e32]">
              {otherUsers.length === 0 ? (
                <div className="py-2 text-center text-xs text-slate-500">No other users available.</div>
              ) : (
                otherUsers.map((u) => {
                  const checked = selectedIds.includes(u.id);
                  return (
                    <label
                      key={u.id}
                      className="flex cursor-pointer items-center justify-between rounded-lg px-2.5 py-2 text-xs hover:bg-slate-200/60 dark:hover:bg-white/5"
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleUser(u.id)}
                          className="accent-blue-600"
                        />
                        <div>
                          <div className="font-medium text-slate-800 dark:text-slate-200">{u.name}</div>
                          {u.login_id && <div className="text-[11px] text-slate-500 dark:text-slate-400">{u.login_id}</div>}
                        </div>
                      </div>
                      <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] uppercase text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                        {u.role}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {submitting ? <LoaderCircle size={14} className="animate-spin" /> : <Plus size={14} />}
              Create group
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface GroupMembersModalProps {
  group: GroupSummary;
  members: GroupMember[];
  allUsers: DirectoryUser[];
  canManage: boolean;
  onClose: () => void;
  onMembersChanged: (members: GroupMember[]) => void;
}

export function GroupMembersModal({
  group,
  members,
  allUsers,
  canManage,
  onClose,
  onMembersChanged,
}: GroupMembersModalProps) {
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const memberIds = new Set(members.map((m) => m.id));
  const availableUsers = allUsers.filter((u) => !memberIds.has(u.id));

  async function addMember(userId: number) {
    if (busyUserId !== null) return;
    setError("");
    setBusyUserId(userId);
    try {
      const response = await fetch(`/api/groups/${group.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to add member.");
      onMembersChanged(data.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add member.");
    } finally {
      setBusyUserId(null);
    }
  }

  async function removeMember(userId: number) {
    if (busyUserId !== null) return;
    setError("");
    setBusyUserId(userId);
    try {
      const response = await fetch(`/api/groups/${group.id}/members`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to remove member.");
      onMembersChanged(data.members);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to remove member.");
    } finally {
      setBusyUserId(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4 dark:bg-black/70">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#10182b] dark:text-slate-100">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">{group.name}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{members.length} members</p>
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

        {error && (
          <div role="alert" className="mb-3 rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="mb-4">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Current members
          </div>
          <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-white/10 dark:bg-[#141e32]">
            {members.map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs">
                <div>
                  <div className="font-medium text-slate-800 dark:text-slate-200">{m.name}</div>
                  {m.login_id && <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.login_id}</div>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-md border border-blue-500/20 bg-blue-500/10 px-2 py-0.5 text-[10px] uppercase text-blue-700 dark:border-blue-400/20 dark:text-blue-300">
                    {m.role}
                  </span>
                  {canManage && m.id !== group.created_by && (
                    <button
                      type="button"
                      onClick={() => void removeMember(m.id)}
                      disabled={busyUserId === m.id}
                      aria-label={`Remove ${m.name}`}
                      className="rounded-lg p-1 text-slate-400 hover:bg-red-500/10 hover:text-red-600 disabled:opacity-50 dark:hover:text-red-300"
                    >
                      {busyUserId === m.id ? <LoaderCircle size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {canManage && (
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Add user to group
            </div>
            <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-white/10 dark:bg-[#141e32]">
              {availableUsers.length === 0 ? (
                <div className="py-2 text-center text-xs text-slate-500">All users are already in this group.</div>
              ) : (
                availableUsers.map((u) => (
                  <div key={u.id} className="flex items-center justify-between rounded-lg px-2.5 py-2 text-xs">
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">{u.name}</div>
                      {u.login_id && <div className="text-[11px] text-slate-500 dark:text-slate-400">{u.login_id}</div>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] uppercase text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                        {u.role}
                      </span>
                      <button
                        type="button"
                        onClick={() => void addMember(u.id)}
                        disabled={busyUserId === u.id}
                        className="flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                      >
                        {busyUserId === u.id ? <LoaderCircle size={12} className="animate-spin" /> : <UserPlus size={12} />}
                        Add
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
