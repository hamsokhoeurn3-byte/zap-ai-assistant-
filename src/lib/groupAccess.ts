import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import type { AuthenticatedUser } from "@/lib/auth";

interface GroupAccessRow extends RowDataPacket {
  id: number;
  name: string;
  description: string | null;
  created_by: number;
  is_member: number;
}

export function parseGroupId(rawId: string): number | null {
  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function getGroupForUser(groupId: number, user: AuthenticatedUser) {
  const [rows] = await pool.execute<GroupAccessRow[]>(
    `SELECT g.id, g.name, g.description, g.created_by,
            EXISTS(
              SELECT 1 FROM group_members gm
              WHERE gm.group_id = g.id AND gm.user_id = ?
            ) AS is_member
     FROM chat_groups g
     WHERE g.id = ?
     LIMIT 1`,
    [user.id, groupId]
  );

  const group = rows[0];
  if (!group) return null;

  const hasAccess =
    user.role === "admin" ||
    group.created_by === user.id ||
    Boolean(group.is_member);

  return { group, hasAccess };
}
