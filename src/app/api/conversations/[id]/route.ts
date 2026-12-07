import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader } from "mysql2";
import pool from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  getConversationWithMessages,
  parseConversationId,
  updateConversationForUser,
} from "@/lib/conversations";

export const runtime = "nodejs";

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
    const conversationId = parseConversationId(id);
    if (!conversationId) {
      return NextResponse.json({ error: "Invalid conversation ID." }, { status: 400 });
    }

    const data = await getConversationWithMessages(conversationId, user.id);
    if (!data) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error("Get conversation error:", error);
    return NextResponse.json(
      { error: "Unable to load conversation." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await context.params;
    const conversationId = parseConversationId(id);
    if (!conversationId) {
      return NextResponse.json({ error: "Invalid conversation ID." }, { status: 400 });
    }

    const body = (await request.json()) as {
      title?: unknown;
      is_pinned?: unknown;
      is_archived?: unknown;
      share?: unknown;
    };

    const updates: {
      title?: string;
      is_pinned?: boolean;
      is_archived?: boolean;
      share?: boolean;
    } = {};

    if (body.title !== undefined) {
      const title = String(body.title || "").replace(/\s+/g, " ").trim();
      if (!title || title.length > 150) {
        return NextResponse.json(
          { error: "Title must be between 1 and 150 characters." },
          { status: 400 }
        );
      }
      updates.title = title;
    }

    if (typeof body.is_pinned === "boolean") {
      updates.is_pinned = body.is_pinned;
    }
    if (typeof body.is_archived === "boolean") {
      updates.is_archived = body.is_archived;
    }
    if (typeof body.share === "boolean") {
      updates.share = body.share;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { error: "No valid update fields supplied." },
        { status: 400 }
      );
    }

    const updated = await updateConversationForUser(conversationId, user.id, updates);
    if (!updated) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    return NextResponse.json({ success: true, conversation: updated });
  } catch (error) {
    console.error("Update conversation error:", error);
    return NextResponse.json(
      { error: "Unable to update conversation." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await context.params;
    const conversationId = parseConversationId(id);
    if (!conversationId) {
      return NextResponse.json({ error: "Invalid conversation ID." }, { status: 400 });
    }

    const [res] = await pool.execute<ResultSetHeader>(
      `DELETE FROM ai_conversations WHERE id = ? AND user_id = ?`,
      [conversationId, user.id]
    );

    if (res.affectedRows === 0) {
      return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete conversation error:", error);
    return NextResponse.json(
      { error: "Unable to delete conversation." },
      { status: 500 }
    );
  }
}
