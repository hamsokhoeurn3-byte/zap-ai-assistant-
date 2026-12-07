import { NextRequest, NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth";
import { GMAIL_SLUG, getGmailConfig } from "@/lib/gmail";
import { getPluginWithPermissions, parsePluginId } from "@/lib/plugins";

export const runtime = "nodejs";

interface ConnectionStatusRow extends RowDataPacket {
  connection_scope: "personal" | "company";
  connection_name: string | null;
  status: "connected" | "expired" | "disconnected" | "error";
  updated_at: string;
}

export async function GET(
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

    if (!record.permissions.can_use && !record.permissions.can_connect && !record.permissions.can_manage) {
      return NextResponse.json(
        { error: "You do not have permission to access this plugin." },
        { status: 403 }
      );
    }

    const [rows] = await pool.execute<ConnectionStatusRow[]>(
      `SELECT connection_scope, connection_name, status, updated_at
       FROM plugin_connections
       WHERE plugin_id = ? AND user_id = ?
       ORDER BY FIELD(status, 'connected', 'expired', 'error', 'disconnected'), updated_at DESC
       LIMIT 1`,
      [pluginId, user.id]
    );

    const conn = rows[0];
    const connectionStatus = conn?.status ?? "disconnected";

    if (record.plugin.slug === GMAIL_SLUG) {
      const gmailConfig = getGmailConfig(request.nextUrl.origin);
      return NextResponse.json({
        plugin: record.plugin,
        permissions: record.permissions,
        connection: {
          status: connectionStatus,
          connectionName: conn?.connection_name ?? null,
          scope: conn?.connection_scope ?? null,
          updatedAt: conn?.updated_at ?? null,
        },
        oauthReady: gmailConfig.configured,
        redirectUri: gmailConfig.redirectUri,
        connectUrl: "/api/integrations/gmail/connect",
        notice: gmailConfig.configured
          ? "Ready to connect your Google account via OAuth 2.0."
          : "Google OAuth credentials (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET) are not configured in .env.local yet.",
      });
    }

    return NextResponse.json({
      plugin: record.plugin,
      permissions: record.permissions,
      connection: {
        status: connectionStatus,
        connectionName: conn?.connection_name ?? null,
        scope: conn?.connection_scope ?? null,
        updatedAt: conn?.updated_at ?? null,
      },
      oauthReady: false,
      notice: `OAuth integration for ${record.plugin.name} will be implemented in a later phase.`,
    });
  } catch (error) {
    console.error("Plugin status error:", error);
    return NextResponse.json(
      { error: "Unable to check plugin connection status." },
      { status: 500 }
    );
  }
}
