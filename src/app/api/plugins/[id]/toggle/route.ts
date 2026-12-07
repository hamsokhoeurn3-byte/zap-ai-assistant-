import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader } from "mysql2";
import pool from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth";
import { getPluginWithPermissions, logPluginAction, parsePluginId } from "@/lib/plugins";

export const runtime = "nodejs";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { id } = await context.params;
    const pluginId = parsePluginId(id);
    if (!pluginId) {
      return NextResponse.json({ error: "Invalid plugin ID." }, { status: 400 });
    }

    const record = await getPluginWithPermissions(pluginId, user.role_id);
    if (!record) {
      return NextResponse.json({ error: "Plugin not found." }, { status: 404 });
    }

    if (!record.permissions.can_install && !record.permissions.can_manage) {
      await logPluginAction({
        pluginId,
        userId: user.id,
        action: "toggle",
        status: "failed",
        details: { reason: "permission_denied", role: user.role },
      });
      return NextResponse.json(
        { error: `Your role (${user.role}) does not have permission to manage plugins.` },
        { status: 403 }
      );
    }

    const body = await request.json();
    const nextStatus =
      body.status === "enabled" || body.status === "disabled" ? body.status : null;

    if (!nextStatus) {
      return NextResponse.json(
        { error: "Status must be 'enabled' or 'disabled'." },
        { status: 400 }
      );
    }

    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE user_plugins SET status = ? WHERE user_id = ? AND plugin_id = ?`,
      [nextStatus, user.id, pluginId]
    );

    if (result.affectedRows === 0) {
      return NextResponse.json(
        { error: "Plugin is not installed for your account." },
        { status: 404 }
      );
    }

    await logPluginAction({
      pluginId,
      userId: user.id,
      action: nextStatus === "enabled" ? "enable" : "disable",
      status: "success",
      details: { status: nextStatus },
    });

    return NextResponse.json({
      success: true,
      status: nextStatus,
      message: `${record.plugin.name} ${nextStatus}.`,
    });
  } catch (error) {
    console.error("Toggle plugin error:", error);
    return NextResponse.json(
      { error: "Unable to update plugin status." },
      { status: 500 }
    );
  }
}
