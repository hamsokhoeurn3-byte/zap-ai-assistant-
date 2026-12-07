import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";

const COOKIE_NAME = "zap_ai_session";

export type AuthenticatedUser = {
  id: number;
  login_id: string | null;
  name: string;
  email: string | null;
  role_id: number;
  role: string;
};

interface AuthenticatedUserRow extends RowDataPacket {
  id: number;
  login_id: string | null;
  name: string;
  email: string | null;
  role_id: number;
  role: string;
}

export function canManageGroups(role: string) {
  return role === "admin" || role === "manager";
}

export async function getAuthenticatedUser(): Promise<AuthenticatedUser | null> {
  const session = await getSession();
  if (!session) return null;

  const [users] = await pool.execute<AuthenticatedUserRow[]>(
    `SELECT u.id, u.login_id, u.name, u.email, u.role_id, r.name AS role
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = ?
     LIMIT 1`,
    [session.userId]
  );

  return users[0] ?? null;
}

function getSecret() {
  const secret = process.env.AUTH_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET is missing or invalid.");
  }

  return new TextEncoder().encode(secret);
}

export async function createSessionToken(
  user: {
    id: number;
    role: string;
  },
  expiresIn = "7d"
) {
  return new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getSecret());
}

export async function setSessionCookie(token: string) {
  const cookieStore = await cookies();

  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function getSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;

  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getSecret());

    const userId = Number(payload.sub);

    if (!Number.isSafeInteger(userId) || userId <= 0) {
      return null;
    }

    return {
      userId,
      role: String(payload.role || "staff"),
    };
  } catch {
    return null;
  }
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();

  cookieStore.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}
