import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import { canManageGroups, getAuthenticatedUser } from "@/lib/auth";

export const runtime = "nodejs";

interface UserListRow extends RowDataPacket {
  id: number;
  login_id: string | null;
  name: string;
  role: string;
}

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    if (!canManageGroups(user.role)) {
      return NextResponse.json(
        { error: "Only admin and manager can list users." },
        { status: 403 }
      );
    }

    const [users] = await pool.execute<UserListRow[]>(
      `SELECT u.id, u.login_id, u.name, r.name AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       ORDER BY u.role_id ASC, u.id ASC`
    );

    return NextResponse.json({ users });
  } catch (error) {
    console.error("List users error:", error);
    return NextResponse.json(
      { error: "Unable to load users." },
      { status: 500 }
    );
  }
}
