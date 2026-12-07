import { NextResponse } from "next/server";
import pool from "@/lib/db";

export const runtime = "nodejs";

export async function GET() {
  try {
    const [rows] = await pool.query(
      "SELECT DATABASE() AS database_name, VERSION() AS mysql_version"
    );

    return NextResponse.json({
      success: true,
      message: "ZAP AI connected to MySQL successfully!",
      database: rows,
    });
  } catch (error) {
    console.error("MySQL connection error:", error);
    const err = error as { code?: string; errno?: number; message?: string };

    return NextResponse.json(
      {
        success: false,
        message: "MySQL connection failed. Check your database settings.",
        errorCode: err.code || "UNKNOWN",
        errorMessage: err.message || "Connection failed",
        envCheck: {
          hasDbHost: Boolean(process.env.DB_HOST),
          dbPort: process.env.DB_PORT || "(default 3306)",
          hasDbName: Boolean(process.env.DB_NAME),
          hasDbUser: Boolean(process.env.DB_USER),
          hasDbPassword: Boolean(process.env.DB_PASSWORD),
          dbSsl: process.env.DB_SSL || "(unset)",
          hasAuthSecret: Boolean(
            process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 32
          ),
        },
      },
      { status: 500 }
    );
  }
}
