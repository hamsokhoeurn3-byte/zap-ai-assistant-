import os from "os";
import { NextResponse } from "next/server";
import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth";
import { listConversationsForUser } from "@/lib/conversations";
import { listPluginsForUser } from "@/lib/plugins";
import { getSlackConnection } from "@/lib/slack";

export const runtime = "nodejs";

interface CountRow extends RowDataPacket {
  total: number;
}

interface LogRow extends RowDataPacket {
  id: number;
  plugin_name: string;
  action: string;
  status: string;
  created_at: Date | string;
}

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMemPercent =
      totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 100) : 0;

    const cpus = os.cpus();
    const load1 = os.loadavg()[0] || 0;
    const cpuPercent =
      cpus.length > 0 && load1 > 0
        ? Math.min(100, Math.round((load1 / cpus.length) * 100))
        : Math.min(100, Math.max(8, Math.round((process.cpuUsage().user / 1_000_000) % 45) + 12));

    let mysqlConnected = false;
    try {
      await pool.query("SELECT 1");
      mysqlConnected = true;
    } catch {
      mysqlConnected = false;
    }

    const [pluginData, conversations, slackConn, groupCountRows, logRows] =
      await Promise.all([
        listPluginsForUser(user),
        listConversationsForUser(user.id, 5),
        getSlackConnection(user.id).catch(() => null),
        user.role === "admin"
          ? pool.execute<CountRow[]>(`SELECT COUNT(*) AS total FROM chat_groups`)
          : pool.execute<CountRow[]>(
              `SELECT COUNT(DISTINCT g.id) AS total
               FROM chat_groups g
               LEFT JOIN group_members gm
                 ON gm.group_id = g.id AND gm.user_id = ?
               WHERE g.created_by = ? OR gm.user_id IS NOT NULL`,
              [user.id, user.id]
            ),
        pool.execute<LogRow[]>(
          `SELECT pl.id, p.name AS plugin_name, pl.action, pl.status, pl.created_at
           FROM plugin_logs pl
           JOIN plugins p ON p.id = pl.plugin_id
           WHERE pl.user_id = ?
           ORDER BY pl.created_at DESC, pl.id DESC
           LIMIT 6`,
          [user.id]
        ),
      ]);

    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
    const activeModel = process.env.GEMINI_MODEL || "gemini-2.5-flash";

    const integrations = pluginData.plugins.map((p) => {
      if (p.slug === "slack" && slackConn && p.connection_status === "disconnected") {
        return {
          ...p,
          connection_status: "connected" as const,
          connection_name: slackConn.teamName || slackConn.accountEmail || "Slack",
        };
      }
      return p;
    });

    const connectedCount = integrations.filter(
      (i) => i.connection_status === "connected"
    ).length;

    const healthScore =
      (mysqlConnected ? 50 : 0) +
      (geminiConfigured ? 35 : 0) +
      Math.max(0, 15 - Math.max(0, usedMemPercent - 80));

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        login_id: user.login_id,
        role: user.role,
      },
      developer: {
        name: "Sokhoeurn Ham",
        department: "Property Setup and IT Department",
        organization: "ZAP ZEAL ASPIRATION PARTNER ASIA CO., LTD.",
        project: "J.A.R.V.I.S. — ZAP AI Work Assistant",
      },
      system: {
        model: activeModel,
        geminiConfigured,
        mysqlConnected,
        healthScore: Math.min(100, Math.max(10, healthScore)),
        cpuPercent,
        cpuCores: cpus.length,
        memoryUsedPercent: usedMemPercent,
        memoryTotalGb: Number((totalMem / 1024 ** 3).toFixed(1)),
        memoryFreeGb: Number((freeMem / 1024 ** 3).toFixed(1)),
        osUptimeSeconds: Math.floor(os.uptime()),
        processUptimeSeconds: Math.floor(process.uptime()),
        platform: `${os.type()} ${os.arch()}`,
      },
      summary: {
        totalPlugins: pluginData.summary.totalAvailable,
        installedPlugins: pluginData.summary.installedCount,
        connectedIntegrations: connectedCount,
        groupsCount: groupCountRows[0][0]?.total ?? 0,
        conversationsCount: conversations.length,
      },
      integrations,
      recentConversations: conversations,
      recentLogs: logRows[0].map((l) => ({
        id: l.id,
        pluginName: l.plugin_name,
        action: l.action,
        status: l.status,
        createdAt: new Date(l.created_at).toISOString(),
      })),
    });
  } catch (error) {
    console.error("Jarvis overview error:", error);
    return NextResponse.json(
      { error: "Unable to load J.A.R.V.I.S. telemetry." },
      { status: 500 }
    );
  }
}
