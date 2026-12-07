import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader } from "mysql2";
import pool from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth";
import { getPluginWithPermissions, logPluginAction, parsePluginId } from "@/lib/plugins";

export const runtime = "nodejs";

export async function DELETE(
  _request: NextRequest,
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
        action: "uninstall",
        status: "failed",
        details: { reason: "permission_denied", role: user.role },
      });
      return NextResponse.json(
        { error: `Your role (${user.role}) does not have permission to remove plugins.` },
        { status: 403 }
      );
    }

    const connection = await pool.getConnection();
    let affected = 0;

    try {
      await connection.beginTransaction();

      const [res] = await connection.execute<ResultSetHeader>(
        `DELETE FROM user_plugins WHERE user_id = ? AND plugin_id = ?`,
        [user.id, pluginId]
      );
      affected = res.affectedRows;

      await connection.execute(
        `DELETE FROM plugin_connections WHERE user_id = ? AND plugin_id = ?`,
        [user.id, pluginId]
      );

      await connection.commit();
    } catch (txError) {
      await connection.rollback();
      throw txError;
    } finally {
      connection.release();
    }

    if (affected === 0) {
      return NextResponse.json(
        { error: "Plugin is not installed for your account." },
        { status: 404 }
      );
    }

    await logPluginAction({
      pluginId,
      userId: user.id,
      action: "uninstall",
      status: "success",
      details: { slug: record.plugin.slug },
    });

    return NextResponse.json({
      success: true,
      message: `${record.plugin.name} removed from your plugins.`,
    });
  } catch (error) {
    console.error("Remove plugin error:", error);
    return NextResponse.json(
      { error: "Unable to remove plugin." },
      { status: 500 }
    );
  }
}
