import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import pool from "@/lib/db";
import { createSessionToken } from "@/lib/auth";
import type { RowDataPacket } from "mysql2";

export const runtime = "nodejs";

interface UserRow extends RowDataPacket {
  id: number;
  login_id: string | null;
  name: string;
  email: string | null;
  password: string;
  role: string;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const identifier = String(
      body.identifier ?? body.login_id ?? body.username ?? body.email ?? ""
    ).trim();
    const password = String(body.password || "");
    const rememberMe = Boolean(body.rememberMe);

    if (!identifier || !password) {
      return NextResponse.json(
        { error: "Login ID and password are required." },
        { status: 400 }
      );
    }

    const isNumericId = /^\d+$/.test(identifier);
    const numericId = isNumericId ? Number(identifier) : null;
    const normalized = identifier.toLowerCase();

    const [users] =
      numericId && Number.isSafeInteger(numericId) && numericId > 0
        ? await pool.execute<UserRow[]>(
            `SELECT u.id, u.login_id, u.name, u.email, u.password, r.name AS role
             FROM users u
             JOIN roles r ON r.id = u.role_id
             WHERE u.id = ? OR LOWER(u.login_id) = ? OR LOWER(u.name) = ?
             ORDER BY (u.id = ?) DESC
             LIMIT 10`,
            [numericId, normalized, normalized, numericId]
          )
        : await pool.execute<UserRow[]>(
            `SELECT u.id, u.login_id, u.name, u.email, u.password, r.name AS role
             FROM users u
             JOIN roles r ON r.id = u.role_id
             WHERE LOWER(u.login_id) = ? OR LOWER(u.name) = ? OR LOWER(u.email) = ?
             ORDER BY (LOWER(u.login_id) = ?) DESC
             LIMIT 10`,
            [normalized, normalized, normalized, normalized]
          );

    let matchedUser: UserRow | null = null;
    for (const candidate of users) {
      if (await bcrypt.compare(password, candidate.password)) {
        matchedUser = candidate;
        break;
      }
    }

    if (!matchedUser) {
      return NextResponse.json(
        { error: "Invalid login ID or password." },
        { status: 401 }
      );
    }

    const token = await createSessionToken(
      matchedUser,
      rememberMe ? "30d" : "1d"
    );

    const response = NextResponse.json({
      success: true,
      message: "Login successful.",
      user: {
        id: matchedUser.id,
        login_id: matchedUser.login_id,
        name: matchedUser.name,
        email: matchedUser.email,
        role: matchedUser.role,
      },
    });

    response.cookies.set("zap_ai_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      ...(rememberMe ? { maxAge: 60 * 60 * 24 * 30 } : {}),
    });

    return response;
  } catch (error) {
    console.error("Login error:", error);

    return NextResponse.json(
      { error: "Unable to log in. Please try again." },
      { status: 500 }
    );
  }
}
