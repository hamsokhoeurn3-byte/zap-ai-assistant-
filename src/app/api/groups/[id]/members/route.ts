import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import { canManageGroups, getAuthenticatedUser } from "@/lib/auth";
import { getGroupForUser, parseGroupId } from "@/lib/groupAccess";

export const runtime = "nodejs";

interface MemberRow extends RowDataPacket {
  id: number;
  login_id: string | null;
  name: string;
  role: string;
  joined_at: string;
}

async function fetchGroupMembers(groupId: number) {
  const [members] = await pool.execute<MemberRow[]>(
    `SELECT u.id, u.login_id, u.name, r.name AS role, gm.joined_at
     FROM group_members gm
     JOIN users u ON u.id = gm.user_id
     JOIN roles r ON r.id = u.role_id
     WHERE gm.group_id = ?
     ORDER BY u.role_id ASC, gm.joined_at ASC`,
    [groupId]
  );
  return members;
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

    const members = await fetchGroupMembers(groupId);
    return NextResponse.json({ members });
  } catch (error) {
    console.error("List members error:", error);
    return NextResponse.json(
      { error: "Unable to load group members." },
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

    if (!canManageGroups(user.role)) {
      return NextResponse.json(
        { error: "Only admin and manager can add group members." },
        { status: 403 }
      );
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

    const body = await request.json();
    const targetUserId = Number(body.userId);
    if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0) {
      return NextResponse.json({ error: "Valid userId is required." }, { status: 400 });
    }

    const [targetUsers] = await pool.execute<RowDataPacket[]>(
      `SELECT id FROM users WHERE id = ? LIMIT 1`,
      [targetUserId]
    );
    if (targetUsers.length === 0) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    await pool.execute(
      `INSERT IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)`,
      [groupId, targetUserId]
    );

    const members = await fetchGroupMembers(groupId);
    return NextResponse.json({ members });
  } catch (error) {
    console.error("Add member error:", error);
    return NextResponse.json(
      { error: "Unable to add user to group." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    if (!canManageGroups(user.role)) {
      return NextResponse.json(
        { error: "Only admin and manager can remove group members." },
        { status: 403 }
      );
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

    const body = await request.json();
    const targetUserId = Number(body.userId);
    if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0) {
      return NextResponse.json({ error: "Valid userId is required." }, { status: 400 });
    }

    if (targetUserId === access.group.created_by) {
      return NextResponse.json(
        { error: "Cannot remove the group creator." },
        { status: 400 }
      );
    }

    await pool.execute<ResultSetHeader>(
      `DELETE FROM group_members WHERE group_id = ? AND user_id = ?`,
      [groupId, targetUserId]
    );

    const members = await fetchGroupMembers(groupId);
    return NextResponse.json({ members });
  } catch (error) {
    console.error("Remove member error:", error);
    return NextResponse.json(
      { error: "Unable to remove user from group." },
      { status: 500 }
    );
  }
}
