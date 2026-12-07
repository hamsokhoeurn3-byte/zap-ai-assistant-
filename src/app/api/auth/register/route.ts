import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import pool from "@/lib/db";
import { createSessionToken } from "@/lib/auth";
import type { ResultSetHeader, RowDataPacket } from "mysql2";

export const runtime = "nodejs";

interface UserRow extends RowDataPacket {
  id: number;
  role: string;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");

    if (!name || !email || !password) {
      return NextResponse.json(
        { error: "Name, email and password are required." },
        { status: 400 }
      );
    }

    if (name.length > 150 || email.length > 190) {
      return NextResponse.json(
        { error: "Name or email is too long." },
        { status: 400 }
      );
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400 }
      );
    }

    if (password.length < 10 || password.length > 72) {
      return NextResponse.json(
        { error: "Password must be between 10 and 72 characters." },
        { status: 400 }
      );
    }

    const [existing] = await pool.execute<RowDataPacket[]>(
      "SELECT id FROM users WHERE email = ? LIMIT 1",
      [email]
    );

    if (existing.length > 0) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const [roles] = await pool.execute<RowDataPacket[]>(
      "SELECT id FROM roles WHERE name = ? LIMIT 1",
      ["staff"]
    );

    if (roles.length === 0) {
      return NextResponse.json(
        { error: "Staff role is missing. Check the roles table." },
        { status: 500 }
      );
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const connection = await pool.getConnection();
    let user: UserRow;
    let token: string;

    try {
      await connection.beginTransaction();

      const [result] = await connection.execute<ResultSetHeader>(
        `INSERT INTO users (name, email, password, role_id)
         VALUES (?, ?, ?, ?)`,
        [name, email, passwordHash, roles[0].id]
      );

      const [newUsers] = await connection.execute<UserRow[]>(
        `SELECT u.id, r.name AS role
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.id = ?
         LIMIT 1`,
        [result.insertId]
      );

      user = newUsers[0];
      token = await createSessionToken(user);

      await connection.commit();
    } catch (txError) {
      await connection.rollback();
      throw txError;
    } finally {
      connection.release();
    }

    const response = NextResponse.json({
      success: true,
      message: "Account created successfully.",
      user: {
        id: user.id,
        name,
        email,
        role: user.role,
      },
    });

    response.cookies.set("zap_ai_session", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error) {
    console.error("Registration error:", error);

    return NextResponse.json(
      { error: "Unable to create your account. Please try again." },
      { status: 500 }
    );
  }
}
