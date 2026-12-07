import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth";
import { getPluginWithPermissions, logPluginAction, parsePluginId } from "@/lib/plugins";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json();
    const rawId = body.pluginId ?? body.id;
    const rawSlug = typeof body.slug === "string" ? body.slug.trim() : "";

    const target =
      rawId !== undefined && rawId !== null
        ? parsePluginId(String(rawId))
        : rawSlug || null;

    if (!target) {
      return NextResponse.json(
        { error: "Valid pluginId or slug is required." },
        { status: 400 }
      );
    }

    const record = await getPluginWithPermissions(target, user.role_id);
    if (!record) {
      return NextResponse.json({ error: "Plugin not found." }, { status: 404 });
    }

    if (!record.permissions.can_install) {
      await logPluginAction({
        pluginId: record.plugin.id,
        userId: user.id,
        action: "install",
        status: "failed",
        details: { reason: "permission_denied", role: user.role },
      });
      return NextResponse.json(
        { error: `Your role (${user.role}) does not have permission to install plugins.` },
        { status: 403 }
      );
    }

    if (record.plugin.status === "disabled") {
      return NextResponse.json(
        { error: `${record.plugin.name} is currently disabled by administrators.` },
        { status: 400 }
      );
    }

    if (record.plugin.status === "coming_soon") {
      return NextResponse.json(
        { error: `${record.plugin.name} is coming soon and cannot be installed yet.` },
        { status: 400 }
      );
    }

    const [existing] = await pool.execute<RowDataPacket[]>(
      `SELECT id FROM user_plugins WHERE user_id = ? AND plugin_id = ? LIMIT 1`,
      [user.id, record.plugin.id]
    );

    if (existing.length > 0) {
      return NextResponse.json(
        { error: `${record.plugin.name} is already installed.` },
        { status: 409 }
      );
    }

    await pool.execute(
      `INSERT INTO user_plugins (user_id, plugin_id, installed_by, status)
       VALUES (?, ?, ?, 'enabled')`,
      [user.id, record.plugin.id, user.id]
    );

    await logPluginAction({
      pluginId: record.plugin.id,
      userId: user.id,
      action: "install",
      status: "success",
      details: { slug: record.plugin.slug },
    });

    return NextResponse.json(
      {
        success: true,
        message: `${record.plugin.name} installed successfully.`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Install plugin error:", error);
    return NextResponse.json(
      { error: "Unable to install plugin." },
      { status: 500 }
    );
  }
}
