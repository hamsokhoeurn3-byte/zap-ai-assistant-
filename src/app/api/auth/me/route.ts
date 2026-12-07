import { NextResponse } from "next/server";
import pool from "@/lib/db";
import { getSession } from "@/lib/auth";
import type { RowDataPacket } from "mysql2";

export const runtime = "nodejs";

interface UserRow extends RowDataPacket {
  id: number;
  login_id: string | null;
  name: string;
  email: string | null;
  role: string;
}

export async function GET() {
  try {
    const session = await getSession();

    if (!session) {
      return NextResponse.json(
        { authenticated: false },
        { status: 401 }
      );
    }

    const [users] = await pool.execute<UserRow[]>(
      `SELECT u.id, u.login_id, u.name, u.email, r.name AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = ?
       LIMIT 1`,
      [session.userId]
    );

    if (users.length === 0) {
      return NextResponse.json(
        { authenticated: false },
        { status: 401 }
      );
    }

    return NextResponse.json({
      authenticated: true,
      user: users[0],
    });
  } catch (error) {
    console.error("Session check error:", error);

    return NextResponse.json(
      { error: "Unable to check your session." },
      { status: 500 }
    );
  }
}
