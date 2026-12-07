import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import type { AuthenticatedUser } from "@/lib/auth";

export type PluginCatalogStatus = "available" | "coming_soon" | "disabled";
export type UserPluginStatus = "installed" | "enabled" | "disabled";
export type ConnectionStatus = "connected" | "expired" | "disconnected" | "error";

export type PluginPermissions = {
  can_install: boolean;
  can_connect: boolean;
  can_use: boolean;
  can_manage: boolean;
};

export type PluginItem = {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  category: string;
  icon: string | null;
  auth_type: "oauth2" | "api_key" | "none";
  plugin_status: PluginCatalogStatus;
  installed: boolean;
  install_status: UserPluginStatus | null;
  installed_at: string | null;
  connection_status: ConnectionStatus;
  connection_name: string | null;
  connection_scope: "personal" | "company" | null;
  permissions: PluginPermissions;
};

export type PluginDashboardSummary = {
  totalAvailable: number;
  installedCount: number;
  connectedCount: number;
  disconnectedCount: number;
};

interface PluginJoinedRow extends RowDataPacket {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  category: string | null;
  icon: string | null;
  auth_type: "oauth2" | "api_key" | "none";
  plugin_status: PluginCatalogStatus;
  install_status: UserPluginStatus | null;
  installed_at: string | null;
  connection_status: ConnectionStatus | null;
  connection_name: string | null;
  connection_scope: "personal" | "company" | null;
  can_install: number | null;
  can_connect: number | null;
  can_use: number | null;
  can_manage: number | null;
}

interface PluginAccessRow extends RowDataPacket {
  id: number;
  slug: string;
  name: string;
  auth_type: "oauth2" | "api_key" | "none";
  status: PluginCatalogStatus;
  can_install: number | null;
  can_connect: number | null;
  can_use: number | null;
  can_manage: number | null;
}

export function parsePluginId(rawId: string): number | null {
  const num = Number(rawId);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export async function listPluginsForUser(user: AuthenticatedUser): Promise<{
  plugins: PluginItem[];
  summary: PluginDashboardSummary;
  categories: string[];
}> {
  const [rows] = await pool.execute<PluginJoinedRow[]>(
    `SELECT
       p.id,
       p.slug,
       p.name,
       p.description,
       p.category,
       p.icon,
       p.auth_type,
       p.status AS plugin_status,
       up.status AS install_status,
       up.installed_at,
       pc.status AS connection_status,
       pc.connection_name,
       pc.connection_scope,
       pp.can_install,
       pp.can_connect,
       pp.can_use,
       pp.can_manage
     FROM plugins p
     LEFT JOIN user_plugins up
       ON up.plugin_id = p.id AND up.user_id = ?
     LEFT JOIN plugin_connections pc
       ON pc.plugin_id = p.id AND pc.user_id = ? AND pc.connection_scope = 'personal'
     LEFT JOIN plugin_permissions pp
       ON pp.plugin_id = p.id AND pp.role_id = ?
     ORDER BY p.id ASC`,
    [user.id, user.id, user.role_id]
  );

  const plugins: PluginItem[] = rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    description: r.description,
    category: r.category || "General",
    icon: r.icon,
    auth_type: r.auth_type,
    plugin_status: r.plugin_status,
    installed: Boolean(r.install_status),
    install_status: r.install_status,
    installed_at: r.installed_at,
    connection_status: r.connection_status ?? "disconnected",
    connection_name: r.connection_name,
    connection_scope: r.connection_scope,
    permissions: {
      can_install: Boolean(r.can_install),
      can_connect: Boolean(r.can_connect),
      can_use: Boolean(r.can_use),
      can_manage: Boolean(r.can_manage),
    },
  }));

  const availablePlugins = plugins.filter((p) => p.plugin_status !== "disabled");
  const installedPlugins = plugins.filter((p) => p.installed);
  const connectedCount = installedPlugins.filter(
    (p) => p.connection_status === "connected"
  ).length;
  const disconnectedCount = Math.max(0, plugins.length - connectedCount);

  const categories = Array.from(
    new Set(plugins.map((p) => p.category).filter(Boolean))
  ).sort();

  return {
    plugins,
    summary: {
      totalAvailable: availablePlugins.length,
      installedCount: installedPlugins.length,
      connectedCount,
      disconnectedCount,
    },
    categories,
  };
}

export async function getPluginWithPermissions(
  pluginIdOrSlug: number | string,
  roleId: number
) {
  const byId = typeof pluginIdOrSlug === "number";
  const [rows] = await pool.execute<PluginAccessRow[]>(
    `SELECT
       p.id,
       p.slug,
       p.name,
       p.auth_type,
       p.status,
       pp.can_install,
       pp.can_connect,
       pp.can_use,
       pp.can_manage
     FROM plugins p
     LEFT JOIN plugin_permissions pp
       ON pp.plugin_id = p.id AND pp.role_id = ?
     WHERE ${byId ? "p.id = ?" : "p.slug = ?"}
     LIMIT 1`,
    [roleId, pluginIdOrSlug]
  );

  const row = rows[0];
  if (!row) return null;

  return {
    plugin: {
      id: row.id,
      slug: row.slug,
      name: row.name,
      auth_type: row.auth_type,
      status: row.status,
    },
    permissions: {
      can_install: Boolean(row.can_install),
      can_connect: Boolean(row.can_connect),
      can_use: Boolean(row.can_use),
      can_manage: Boolean(row.can_manage),
    },
  };
}

export async function logPluginAction(params: {
  pluginId: number;
  userId: number;
  action: string;
  status?: "success" | "failed" | "pending";
  details?: Record<string, unknown>;
}) {
  try {
    await pool.execute(
      `INSERT INTO plugin_logs (plugin_id, user_id, action, status, details)
       VALUES (?, ?, ?, ?, ?)`,
      [
        params.pluginId,
        params.userId,
        params.action,
        params.status ?? "success",
        params.details ? JSON.stringify(params.details) : null,
      ]
    );
  } catch (err) {
    console.error("Plugin log insert warning:", err);
  }
}
