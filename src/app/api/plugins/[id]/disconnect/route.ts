import { NextRequest, NextResponse } from "next/server";
import type { ResultSetHeader } from "mysql2";
import pool from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth";
import { GMAIL_SLUG, revokeGmailConnection } from "@/lib/gmail";
import { getPluginWithPermissions, logPluginAction, parsePluginId } from "@/lib/plugins";

export const runtime = "nodejs";

export async function POST(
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

    if (!record.permissions.can_connect && !record.permissions.can_manage) {
      return NextResponse.json(
        { error: `Your role (${user.role}) cannot disconnect this integration.` },
        { status: 403 }
      );
    }

    if (record.plugin.slug === GMAIL_SLUG) {
      const { revokedAtGoogle } = await revokeGmailConnection(user);
      return NextResponse.json({
        success: true,
        revokedAtGoogle,
        message: revokedAtGoogle
          ? "Gmail disconnected and Google authorization revoked."
          : "Gmail integration is disconnected.",
      });
    }

    const [result] = await pool.execute<ResultSetHeader>(
      `UPDATE plugin_connections
       SET status = 'disconnected',
           access_token_encrypted = NULL,
           refresh_token_encrypted = NULL,
           token_expires_at = NULL
       WHERE plugin_id = ? AND user_id = ?`,
      [pluginId, user.id]
    );

    await logPluginAction({
      pluginId,
      userId: user.id,
      action: "disconnect",
      status: "success",
      details: { affectedRows: result.affectedRows },
    });

    return NextResponse.json({
      success: true,
      message: `${record.plugin.name} integration is disconnected.`,
    });
  } catch (error) {
    console.error("Disconnect plugin error:", error);
    return NextResponse.json(
      { error: "Unable to disconnect integration." },
      { status: 500 }
    );
  }
}
