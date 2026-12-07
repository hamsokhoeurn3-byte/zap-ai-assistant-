import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import { canManageGroups, getAuthenticatedUser } from "@/lib/auth";

export const runtime = "nodejs";

interface GroupRow extends RowDataPacket {
  id: number;
  name: string;
  description: string | null;
  created_by: number;
  created_at: string;
  member_count: number;
}

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const query =
      user.role === "admin"
        ? `SELECT g.id, g.name, g.description, g.created_by, g.created_at,
                  COUNT(DISTINCT gm.user_id) AS member_count
           FROM chat_groups g
           LEFT JOIN group_members gm ON gm.group_id = g.id
           GROUP BY g.id
           ORDER BY g.created_at DESC, g.id DESC`
        : `SELECT g.id, g.name, g.description, g.created_by, g.created_at,
                  COUNT(DISTINCT gm_all.user_id) AS member_count
           FROM chat_groups g
           LEFT JOIN group_members gm_self
             ON gm_self.group_id = g.id AND gm_self.user_id = ?
           LEFT JOIN group_members gm_all ON gm_all.group_id = g.id
           WHERE g.created_by = ? OR gm_self.user_id IS NOT NULL
           GROUP BY g.id
           ORDER BY g.created_at DESC, g.id DESC`;

    const params = user.role === "admin" ? [] : [user.id, user.id];
    const [groups] = await pool.execute<GroupRow[]>(query, params);

    return NextResponse.json({ groups });
  } catch (error) {
    console.error("List groups error:", error);
    return NextResponse.json(
      { error: "Unable to load groups." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    if (!canManageGroups(user.role)) {
      return NextResponse.json(
        { error: "Only admin and manager can create groups." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const name = String(body.name || "").trim();
    const description = String(body.description || "").trim();
    const rawMemberIds = Array.isArray(body.memberIds) ? body.memberIds : [];

    if (!name || name.length > 150) {
      return NextResponse.json(
        { error: "Group name is required and must be 150 characters or fewer." },
        { status: 400 }
      );
    }

    if (description.length > 1000) {
      return NextResponse.json(
        { error: "Description must be 1000 characters or fewer." },
        { status: 400 }
      );
    }

    const memberIds = Array.from(
      new Set<number>([
        user.id,
        ...rawMemberIds
          .map((id: unknown) => Number(id))
          .filter((id: number) => Number.isSafeInteger(id) && id > 0),
      ])
    );

    const connection = await pool.getConnection();
    let groupId: number;

    try {
      await connection.beginTransaction();

      const [result] = await connection.execute<ResultSetHeader>(
        `INSERT INTO chat_groups (name, description, created_by)
         VALUES (?, ?, ?)`,
        [name, description || null, user.id]
      );

      groupId = result.insertId;

      const placeholders = memberIds.map(() => "?").join(", ");
      const [validUsers] = await connection.execute<RowDataPacket[]>(
        `SELECT id FROM users WHERE id IN (${placeholders})`,
        memberIds
      );

      for (const row of validUsers) {
        await connection.execute(
          `INSERT IGNORE INTO group_members (group_id, user_id) VALUES (?, ?)`,
          [groupId, row.id]
        );
      }

      await connection.commit();
    } catch (txError) {
      await connection.rollback();
      throw txError;
    } finally {
      connection.release();
    }

    const [createdRows] = await pool.execute<GroupRow[]>(
      `SELECT g.id, g.name, g.description, g.created_by, g.created_at,
              COUNT(DISTINCT gm.user_id) AS member_count
       FROM chat_groups g
       LEFT JOIN group_members gm ON gm.group_id = g.id
       WHERE g.id = ?
       GROUP BY g.id
       LIMIT 1`,
      [groupId]
    );

    return NextResponse.json(
      { group: createdRows[0] },
      { status: 201 }
    );
  } catch (error) {
    console.error("Create group error:", error);
    return NextResponse.json(
      { error: "Unable to create group." },
      { status: 500 }
    );
  }
}
