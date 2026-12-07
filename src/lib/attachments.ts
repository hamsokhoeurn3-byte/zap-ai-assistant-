import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";

export type MediaAttachment = {
  id: string;
  url: string;
  storedName: string;
  name: string;
  mimeType: string;
  kind: "image" | "video";
  size: number;
};

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per file
export const MAX_ATTACHMENTS_PER_MESSAGE = 4;
export const MAX_GEMINI_INLINE_BYTES = 18 * 1024 * 1024;

export const STORED_FILENAME_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|gif|mp4|webm|mov)$/i;

const MIME_TO_EXT: Record<string, { ext: string; kind: "image" | "video" }> = {
  "image/jpeg": { ext: "jpg", kind: "image" },
  "image/jpg": { ext: "jpg", kind: "image" },
  "image/png": { ext: "png", kind: "image" },
  "image/webp": { ext: "webp", kind: "image" },
  "image/gif": { ext: "gif", kind: "image" },
  "video/mp4": { ext: "mp4", kind: "video" },
  "video/webm": { ext: "webm", kind: "video" },
  "video/quicktime": { ext: "mov", kind: "video" },
};

const EXT_TO_MIME: Record<string, { mimeType: string; ext: string; kind: "image" | "video" }> = {
  jpg: { mimeType: "image/jpeg", ext: "jpg", kind: "image" },
  jpeg: { mimeType: "image/jpeg", ext: "jpg", kind: "image" },
  png: { mimeType: "image/png", ext: "png", kind: "image" },
  webp: { mimeType: "image/webp", ext: "webp", kind: "image" },
  gif: { mimeType: "image/gif", ext: "gif", kind: "image" },
  mp4: { mimeType: "video/mp4", ext: "mp4", kind: "video" },
  webm: { mimeType: "video/webm", ext: "webm", kind: "video" },
  mov: { mimeType: "video/quicktime", ext: "mov", kind: "video" },
};

export function resolveMediaInfo(
  mimeType: string,
  originalName: string
): { mimeType: string; ext: string; kind: "image" | "video" } | null {
  const normalizedMime = mimeType.toLowerCase().split(";")[0].trim();
  const byMime = MIME_TO_EXT[normalizedMime];
  if (byMime) {
    return {
      mimeType: normalizedMime === "image/jpg" ? "image/jpeg" : normalizedMime,
      ext: byMime.ext,
      kind: byMime.kind,
    };
  }

  const ext = path.extname(originalName).replace(/^\./, "").toLowerCase();
  return EXT_TO_MIME[ext] ?? null;
}

export function getMimeFromStoredName(storedName: string): string {
  const ext = path.extname(storedName).replace(/^\./, "").toLowerCase();
  return EXT_TO_MIME[ext]?.mimeType ?? "application/octet-stream";
}

export async function getUploadDir(): Promise<string> {
  const customDir = (process.env.UPLOAD_DIR || "").trim();
  if (customDir) {
    await mkdir(customDir, { recursive: true });
    return customDir;
  }

  if (process.env.VERCEL === "1") {
    const tmpDir = path.join(os.tmpdir(), "zap-ai-uploads", "chat");
    await mkdir(tmpDir, { recursive: true });
    return tmpDir;
  }

  const localDir = path.join(process.cwd(), "uploads", "chat");
  try {
    await mkdir(localDir, { recursive: true });
    return localDir;
  } catch {
    const tmpDir = path.join(os.tmpdir(), "zap-ai-uploads", "chat");
    await mkdir(tmpDir, { recursive: true });
    return tmpDir;
  }
}

export function parseAttachmentsJson(raw: unknown): MediaAttachment[] {
  if (!raw) return [];
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    return sanitizeAttachmentsInput(parsed);
  } catch {
    return [];
  }
}

export function sanitizeAttachmentsInput(raw: unknown): MediaAttachment[] {
  if (!Array.isArray(raw)) return [];
  const clean: MediaAttachment[] = [];

  for (const item of raw.slice(0, MAX_ATTACHMENTS_PER_MESSAGE)) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const storedName = String(obj.storedName || "").trim();
    if (!STORED_FILENAME_REGEX.test(storedName)) continue;

    const kind = obj.kind === "video" ? "video" : obj.kind === "image" ? "image" : null;
    if (!kind) continue;

    const mimeType = String(obj.mimeType || getMimeFromStoredName(storedName)).trim();
    const resolved = resolveMediaInfo(mimeType, storedName);
    if (!resolved) continue;

    const size = Number(obj.size);
    clean.push({
      id: String(obj.id || storedName).slice(0, 64),
      storedName,
      url: `/api/uploads/${encodeURIComponent(storedName)}`,
      name: String(obj.name || storedName).slice(0, 180),
      mimeType: resolved.mimeType,
      kind: resolved.kind,
      size: Number.isFinite(size) && size >= 0 ? size : 0,
    });
  }

  return clean;
}

let ensureColumnsPromise: Promise<void> | null = null;

interface ColumnRow extends RowDataPacket {
  TABLE_NAME: string;
}

async function ensureColumn(tableName: "messages" | "ai_messages"): Promise<void> {
  const [rows] = await pool.execute<ColumnRow[]>(
    `SELECT TABLE_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = 'attachments_json'
     LIMIT 1`,
    [tableName]
  );

  if (rows.length === 0) {
    await pool.execute(
      `ALTER TABLE ${tableName} ADD COLUMN attachments_json TEXT NULL`
    );
  }
}

export function ensureAttachmentColumns(): Promise<void> {
  if (!ensureColumnsPromise) {
    ensureColumnsPromise = (async () => {
      await ensureColumn("messages");
      await ensureColumn("ai_messages");
    })().catch((err) => {
      ensureColumnsPromise = null;
      throw err;
    });
  }
  return ensureColumnsPromise;
}
