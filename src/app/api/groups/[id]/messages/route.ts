import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  ensureAttachmentColumns,
  parseAttachmentsJson,
  sanitizeAttachmentsInput,
} from "@/lib/attachments";
import { getGroupForUser, parseGroupId } from "@/lib/groupAccess";

export const runtime = "nodejs";

interface GroupMessageRow extends RowDataPacket {
  id: number;
  group_id: number;
  user_id: number;
  sender_name: string;
  sender_login_id: string | null;
  sender_role: string;
  message: string;
  attachments_json: string | null;
  created_at: string;
}

function serializeGroupMessage(row: GroupMessageRow) {
  return {
    id: row.id,
    group_id: row.group_id,
    user_id: row.user_id,
    sender_name: row.sender_name,
    sender_login_id: row.sender_login_id,
    sender_role: row.sender_role,
    message: row.message,
    attachments: parseAttachmentsJson(row.attachments_json),
    created_at: row.created_at,
  };
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await context.params;
    const groupId = parseGroupId(id);
    if (!groupId) {
      return NextResponse.json({ error: "Invalid group ID." }, { status: 400 });
    }

    const access = await getGroupForUser(groupId, user);
    if (!access) {
      return NextResponse.json({ error: "Group not found." }, { status: 404 });
    }
    if (!access.hasAccess) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    await ensureAttachmentColumns();

    const [messages] = await pool.execute<GroupMessageRow[]>(
      `SELECT m.id, m.group_id, m.user_id,
              u.name AS sender_name, u.login_id AS sender_login_id,
              r.name AS sender_role, m.message, m.attachments_json, m.created_at
       FROM messages m
       JOIN users u ON u.id = m.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE m.group_id = ?
       ORDER BY m.created_at ASC, m.id ASC
       LIMIT 200`,
      [groupId]
    );

    return NextResponse.json({ messages: messages.map(serializeGroupMessage) });
  } catch (error) {
    console.error("Load group messages error:", error);
    return NextResponse.json(
      { error: "Unable to load group messages." },
      { status: 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await context.params;
    const groupId = parseGroupId(id);
    if (!groupId) {
      return NextResponse.json({ error: "Invalid group ID." }, { status: 400 });
    }

    const access = await getGroupForUser(groupId, user);
    if (!access) {
      return NextResponse.json({ error: "Group not found." }, { status: 404 });
    }
    if (!access.hasAccess) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    await ensureAttachmentColumns();

    const body = await request.json();
    const message = String(body.message || "").trim();
    const attachments = sanitizeAttachmentsInput(body.attachments);

    if ((!message && attachments.length === 0) || message.length > 6000) {
      return NextResponse.json(
        { error: "Please enter a message (max 6000 characters) or attach a photo/video." },
        { status: 400 }
      );
    }

    const attachmentsJson = attachments.length > 0 ? JSON.stringify(attachments) : null;

    const [result] = await pool.execute<ResultSetHeader>(
      `INSERT INTO messages (group_id, user_id, message, attachments_json) VALUES (?, ?, ?, ?)`,
      [groupId, user.id, message, attachmentsJson]
    );

    const [created] = await pool.execute<GroupMessageRow[]>(
      `SELECT m.id, m.group_id, m.user_id,
              u.name AS sender_name, u.login_id AS sender_login_id,
              r.name AS sender_role, m.message, m.attachments_json, m.created_at
       FROM messages m
       JOIN users u ON u.id = m.user_id
       JOIN roles r ON r.id = u.role_id
       WHERE m.id = ?
       LIMIT 1`,
      [result.insertId]
    );

    return NextResponse.json({ message: serializeGroupMessage(created[0]) }, { status: 201 });
  } catch (error) {
    console.error("Send group message error:", error);
    return NextResponse.json(
      { error: "Unable to send message." },
      { status: 500 }
    );
  }
}
