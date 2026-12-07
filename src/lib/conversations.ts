import crypto from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import {
  ensureAttachmentColumns,
  parseAttachmentsJson,
  type MediaAttachment,
} from "@/lib/attachments";
import pool from "@/lib/db";

export type AiConversationSummary = {
  id: number;
  title: string;
  is_pinned: boolean;
  is_archived: boolean;
  share_token: string | null;
  created_at: string;
  updated_at: string;
};

export type AiMessageRecord = {
  id: number;
  role: "user" | "model";
  text: string;
  attachments?: MediaAttachment[];
  created_at: string;
};

interface ConversationRow extends RowDataPacket {
  id: number;
  user_id: number;
  title: string;
  is_pinned?: number;
  is_archived?: number;
  share_token?: string | null;
  owner_name?: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface MessageRow extends RowDataPacket {
  id: number;
  role: string;
  content: string;
  attachments_json: string | null;
  created_at: Date | string;
}

interface ColumnRow extends RowDataPacket {
  COLUMN_NAME: string;
}

let ensureOptionsPromise: Promise<void> | null = null;

export function ensureConversationOptionColumns(): Promise<void> {
  if (!ensureOptionsPromise) {
    ensureOptionsPromise = (async () => {
      const [rows] = await pool.execute<ColumnRow[]>(
        `SELECT COLUMN_NAME
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'ai_conversations'
           AND COLUMN_NAME IN ('is_pinned', 'is_archived', 'share_token')`
      );
      const existing = new Set(rows.map((r) => r.COLUMN_NAME));
      if (!existing.has("is_pinned")) {
        await pool.execute(
          `ALTER TABLE ai_conversations ADD COLUMN is_pinned TINYINT(1) NOT NULL DEFAULT 0`
        );
      }
      if (!existing.has("is_archived")) {
        await pool.execute(
          `ALTER TABLE ai_conversations ADD COLUMN is_archived TINYINT(1) NOT NULL DEFAULT 0`
        );
      }
      if (!existing.has("share_token")) {
        await pool.execute(
          `ALTER TABLE ai_conversations ADD COLUMN share_token VARCHAR(64) NULL UNIQUE`
        );
      }
    })().catch((err) => {
      ensureOptionsPromise = null;
      throw err;
    });
  }
  return ensureOptionsPromise;
}

function mapConversationSummary(r: ConversationRow): AiConversationSummary {
  return {
    id: r.id,
    title: r.title,
    is_pinned: Boolean(r.is_pinned),
    is_archived: Boolean(r.is_archived),
    share_token: r.share_token ?? null,
    created_at: new Date(r.created_at).toISOString(),
    updated_at: new Date(r.updated_at).toISOString(),
  };
}

export function parseConversationId(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export function deriveConversationTitle(
  firstPrompt: string,
  attachments?: MediaAttachment[]
): string {
  const normalized = firstPrompt.replace(/\s+/g, " ").trim();
  if (!normalized) {
    if (attachments && attachments.length > 0) {
      return attachments[0].kind === "video" ? "Shared video" : "Shared photo";
    }
    return "New conversation";
  }
  if (normalized.length <= 60) return normalized;
  return `${normalized.slice(0, 57).trimEnd()}...`;
}

export async function listConversationsForUser(
  userId: number,
  limit = 40,
  includeArchived = false
): Promise<AiConversationSummary[]> {
  await ensureConversationOptionColumns();
  const safeLimit = Math.min(100, Math.max(1, limit));
  const archiveFilter = includeArchived ? "" : "AND is_archived = 0";
  const [rows] = await pool.execute<ConversationRow[]>(
    `SELECT id, title, is_pinned, is_archived, share_token, created_at, updated_at
     FROM ai_conversations
     WHERE user_id = ? ${archiveFilter}
     ORDER BY is_pinned DESC, updated_at DESC, id DESC
     LIMIT ${safeLimit}`,
    [userId]
  );

  return rows.map(mapConversationSummary);
}

export async function verifyConversationOwnership(
  conversationId: number,
  userId: number
): Promise<{ id: number; title: string } | null> {
  const [rows] = await pool.execute<ConversationRow[]>(
    `SELECT id, title FROM ai_conversations WHERE id = ? AND user_id = ? LIMIT 1`,
    [conversationId, userId]
  );
  const row = rows[0];
  return row ? { id: row.id, title: row.title } : null;
}

export async function getConversationWithMessages(
  conversationId: number,
  userId: number
): Promise<{
  conversation: AiConversationSummary;
  messages: AiMessageRecord[];
} | null> {
  await ensureConversationOptionColumns();
  const [convRows] = await pool.execute<ConversationRow[]>(
    `SELECT id, user_id, title, is_pinned, is_archived, share_token, created_at, updated_at
     FROM ai_conversations
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [conversationId, userId]
  );
  const conv = convRows[0];
  if (!conv) return null;

  await ensureAttachmentColumns();

  const [msgRows] = await pool.execute<MessageRow[]>(
    `SELECT id, role, content, attachments_json, created_at
     FROM ai_messages
     WHERE conversation_id = ?
     ORDER BY id ASC`,
    [conversationId]
  );

  return {
    conversation: mapConversationSummary(conv),
    messages: msgRows.map((m) => {
      const attachments = parseAttachmentsJson(m.attachments_json);
      return {
        id: m.id,
        role: m.role === "model" ? "model" : "user",
        text: m.content,
        ...(attachments.length > 0 ? { attachments } : {}),
        created_at: new Date(m.created_at).toISOString(),
      };
    }),
  };
}

export async function updateConversationForUser(
  conversationId: number,
  userId: number,
  updates: {
    title?: string;
    is_pinned?: boolean;
    is_archived?: boolean;
    share?: boolean;
  }
): Promise<AiConversationSummary | null> {
  await ensureConversationOptionColumns();
  const [existingRows] = await pool.execute<ConversationRow[]>(
    `SELECT id, user_id, title, is_pinned, is_archived, share_token, created_at, updated_at
     FROM ai_conversations
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [conversationId, userId]
  );
  const existing = existingRows[0];
  if (!existing) return null;

  const setClauses: string[] = [];
  const params: Array<string | number | null> = [];

  if (typeof updates.title === "string") {
    setClauses.push("title = ?");
    params.push(updates.title);
  }
  if (typeof updates.is_pinned === "boolean") {
    setClauses.push("is_pinned = ?");
    params.push(updates.is_pinned ? 1 : 0);
  }
  if (typeof updates.is_archived === "boolean") {
    setClauses.push("is_archived = ?");
    params.push(updates.is_archived ? 1 : 0);
    if (updates.is_archived) {
      setClauses.push("is_pinned = 0");
    }
  }
  if (typeof updates.share === "boolean") {
    if (updates.share) {
      const token = existing.share_token || crypto.randomBytes(16).toString("hex");
      setClauses.push("share_token = ?");
      params.push(token);
    } else {
      setClauses.push("share_token = NULL");
    }
  }

  if (setClauses.length > 0) {
    params.push(conversationId, userId);
    await pool.execute(
      `UPDATE ai_conversations SET ${setClauses.join(", ")} WHERE id = ? AND user_id = ?`,
      params
    );
  }

  const [updatedRows] = await pool.execute<ConversationRow[]>(
    `SELECT id, user_id, title, is_pinned, is_archived, share_token, created_at, updated_at
     FROM ai_conversations
     WHERE id = ? AND user_id = ?
     LIMIT 1`,
    [conversationId, userId]
  );

  return updatedRows[0] ? mapConversationSummary(updatedRows[0]) : null;
}

export async function getSharedConversationByToken(token: string): Promise<{
  conversation: AiConversationSummary & { ownerName: string };
  messages: AiMessageRecord[];
} | null> {
  if (!/^[0-9a-f]{16,64}$/i.test(token)) return null;
  await ensureConversationOptionColumns();

  const [convRows] = await pool.execute<ConversationRow[]>(
    `SELECT c.id, c.user_id, c.title, c.is_pinned, c.is_archived, c.share_token,
            c.created_at, c.updated_at, u.name AS owner_name
     FROM ai_conversations c
     JOIN users u ON u.id = c.user_id
     WHERE c.share_token = ?
     LIMIT 1`,
    [token]
  );
  const conv = convRows[0];
  if (!conv) return null;

  await ensureAttachmentColumns();

  const [msgRows] = await pool.execute<MessageRow[]>(
    `SELECT id, role, content, attachments_json, created_at
     FROM ai_messages
     WHERE conversation_id = ?
     ORDER BY id ASC`,
    [conv.id]
  );

  return {
    conversation: {
      ...mapConversationSummary(conv),
      ownerName: conv.owner_name || "ZAP AI User",
    },
    messages: msgRows.map((m) => {
      const attachments = parseAttachmentsJson(m.attachments_json);
      return {
        id: m.id,
        role: m.role === "model" ? "model" : "user",
        text: m.content,
        ...(attachments.length > 0 ? { attachments } : {}),
        created_at: new Date(m.created_at).toISOString(),
      };
    }),
  };
}

export async function saveChatTurn(params: {
  userId: number;
  conversationId: number | null;
  userText: string;
  userAttachments?: MediaAttachment[];
  modelText: string;
}): Promise<{ conversationId: number; title: string }> {
  await ensureAttachmentColumns();
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    let convId = params.conversationId;
    let title: string;

    if (convId !== null) {
      const [rows] = await connection.execute<ConversationRow[]>(
        `SELECT id, title FROM ai_conversations WHERE id = ? AND user_id = ? LIMIT 1`,
        [convId, params.userId]
      );
      if (!rows[0]) {
        throw new Error("Conversation not found.");
      }
      title = rows[0].title;
      await connection.execute(
        `UPDATE ai_conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [convId]
      );
    } else {
      title = deriveConversationTitle(params.userText, params.userAttachments);
      const [res] = await connection.execute<ResultSetHeader>(
        `INSERT INTO ai_conversations (user_id, title) VALUES (?, ?)`,
        [params.userId, title]
      );
      convId = res.insertId;
    }

    const userAttachmentsJson =
      params.userAttachments && params.userAttachments.length > 0
        ? JSON.stringify(params.userAttachments)
        : null;

    await connection.execute(
      `INSERT INTO ai_messages (conversation_id, role, content, attachments_json) VALUES (?, 'user', ?, ?)`,
      [convId, params.userText, userAttachmentsJson]
    );
    await connection.execute(
      `INSERT INTO ai_messages (conversation_id, role, content) VALUES (?, 'model', ?)`,
      [convId, params.modelText]
    );

    await connection.commit();
    return { conversationId: convId, title };
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}
