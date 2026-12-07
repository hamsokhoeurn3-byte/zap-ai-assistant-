import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import type { AuthenticatedUser } from "@/lib/auth";
import { decryptToken, encryptToken } from "@/lib/crypto";
import { logPluginAction, type ConnectionStatus, type PluginPermissions, type UserPluginStatus } from "@/lib/plugins";

export const GMAIL_SLUG = "gmail";
export const GMAIL_STATE_COOKIE = "zap_gmail_oauth_state";

export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/userinfo.email",
  "openid",
];

export class GmailIntegrationError extends Error {
  code: string;
  httpStatus: number;

  constructor(code: string, httpStatus: number, message: string) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

interface GmailContextRow extends RowDataPacket {
  plugin_id: number;
  plugin_name: string;
  plugin_status: "available" | "coming_soon" | "disabled";
  install_status: UserPluginStatus | null;
  can_install: number | null;
  can_connect: number | null;
  can_use: number | null;
  can_manage: number | null;
  connection_id: number | null;
  connection_name: string | null;
  external_account_id: string | null;
  access_token_encrypted: string | null;
  refresh_token_encrypted: string | null;
  token_expires_at: Date | string | null;
  granted_scopes: string | string[] | null;
  connection_status: ConnectionStatus | null;
  connection_updated_at: Date | string | null;
}

export type GmailContext = {
  pluginId: number;
  pluginName: string;
  pluginStatus: "available" | "coming_soon" | "disabled";
  installStatus: UserPluginStatus | null;
  permissions: PluginPermissions;
  connection: {
    id: number;
    email: string | null;
    externalAccountId: string | null;
    accessTokenEncrypted: string | null;
    refreshTokenEncrypted: string | null;
    expiresAt: Date | null;
    scopes: string[];
    status: ConnectionStatus;
    updatedAt: string | null;
  } | null;
};

export type GmailMessageSummary = {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
  unread: boolean;
};

export type GmailMessageDetail = GmailMessageSummary & {
  textBody: string;
  htmlBody: string;
  attachments: Array<{ filename: string; mimeType: string; size: number }>;
};

export function getGmailConfig(requestOrigin?: string) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  const redirectUri =
    (process.env.GOOGLE_GMAIL_REDIRECT_URI || "").trim() ||
    (requestOrigin
      ? `${requestOrigin}/api/integrations/gmail/callback`
      : "http://localhost:3000/api/integrations/gmail/callback");

  return {
    clientId,
    clientSecret,
    redirectUri,
    configured: Boolean(clientId && clientSecret),
  };
}

function parseScopes(raw: string | string[] | null): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String);
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    // Fall back to space-delimited scope string
  }
  return String(raw).split(/\s+/).filter(Boolean);
}

export async function getGmailContext(user: AuthenticatedUser): Promise<GmailContext> {
  const [rows] = await pool.execute<GmailContextRow[]>(
    `SELECT
       p.id AS plugin_id,
       p.name AS plugin_name,
       p.status AS plugin_status,
       up.status AS install_status,
       pp.can_install,
       pp.can_connect,
       pp.can_use,
       pp.can_manage,
       pc.id AS connection_id,
       pc.connection_name,
       pc.external_account_id,
       pc.access_token_encrypted,
       pc.refresh_token_encrypted,
       pc.token_expires_at,
       pc.granted_scopes,
       pc.status AS connection_status,
       pc.updated_at AS connection_updated_at
     FROM plugins p
     LEFT JOIN user_plugins up
       ON up.plugin_id = p.id AND up.user_id = ?
     LEFT JOIN plugin_permissions pp
       ON pp.plugin_id = p.id AND pp.role_id = ?
     LEFT JOIN plugin_connections pc
       ON pc.plugin_id = p.id AND pc.user_id = ? AND pc.connection_scope = 'personal'
     WHERE p.slug = ?
     LIMIT 1`,
    [user.id, user.role_id, user.id, GMAIL_SLUG]
  );

  const row = rows[0];
  if (!row) {
    throw new GmailIntegrationError(
      "GMAIL_PLUGIN_MISSING",
      404,
      "Gmail plugin is not registered in the plugins table."
    );
  }

  return {
    pluginId: row.plugin_id,
    pluginName: row.plugin_name,
    pluginStatus: row.plugin_status,
    installStatus: row.install_status,
    permissions: {
      can_install: Boolean(row.can_install),
      can_connect: Boolean(row.can_connect),
      can_use: Boolean(row.can_use),
      can_manage: Boolean(row.can_manage),
    },
    connection: row.connection_id
      ? {
          id: row.connection_id,
          email: row.connection_name,
          externalAccountId: row.external_account_id,
          accessTokenEncrypted: row.access_token_encrypted,
          refreshTokenEncrypted: row.refresh_token_encrypted,
          expiresAt: row.token_expires_at ? new Date(row.token_expires_at) : null,
          scopes: parseScopes(row.granted_scopes),
          status: row.connection_status ?? "disconnected",
          updatedAt: row.connection_updated_at
            ? new Date(row.connection_updated_at).toISOString()
            : null,
        }
      : null,
  };
}

export async function upsertGmailConnection(params: {
  pluginId: number;
  userId: number;
  canInstall: boolean;
  email: string;
  externalAccountId: string | null;
  accessToken: string;
  refreshToken: string | null;
  expiresInSeconds: number | null;
  scopes: string[];
}) {
  const accessTokenEncrypted = encryptToken(params.accessToken);
  const refreshTokenEncrypted = params.refreshToken ? encryptToken(params.refreshToken) : null;
  const expiresAt =
    params.expiresInSeconds && params.expiresInSeconds > 0
      ? new Date(Date.now() + params.expiresInSeconds * 1000)
      : null;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    await connection.execute(
      `INSERT INTO plugin_connections (
         plugin_id, user_id, connection_scope, connection_name, external_account_id,
         access_token_encrypted, refresh_token_encrypted, token_expires_at,
         granted_scopes, metadata, status
       )
       VALUES (?, ?, 'personal', ?, ?, ?, ?, ?, ?, ?, 'connected')
       ON DUPLICATE KEY UPDATE
         connection_name = VALUES(connection_name),
         external_account_id = VALUES(external_account_id),
         access_token_encrypted = VALUES(access_token_encrypted),
         refresh_token_encrypted = COALESCE(VALUES(refresh_token_encrypted), refresh_token_encrypted),
         token_expires_at = VALUES(token_expires_at),
         granted_scopes = VALUES(granted_scopes),
         metadata = VALUES(metadata),
         status = 'connected'`,
      [
        params.pluginId,
        params.userId,
        params.email,
        params.externalAccountId,
        accessTokenEncrypted,
        refreshTokenEncrypted,
        expiresAt,
        JSON.stringify(params.scopes),
        JSON.stringify({ provider: "google", email: params.email }),
      ]
    );

    if (params.canInstall) {
      await connection.execute(
        `INSERT INTO user_plugins (user_id, plugin_id, installed_by, status)
         VALUES (?, ?, ?, 'enabled')
         ON DUPLICATE KEY UPDATE status = IF(status = 'installed', 'enabled', status)`,
        [params.userId, params.pluginId, params.userId]
      );
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

async function markConnectionStatus(
  pluginId: number,
  userId: number,
  status: ConnectionStatus,
  clearTokens = false
) {
  if (clearTokens) {
    await pool.execute(
      `UPDATE plugin_connections
       SET status = ?,
           access_token_encrypted = NULL,
           refresh_token_encrypted = NULL,
           token_expires_at = NULL
       WHERE plugin_id = ? AND user_id = ? AND connection_scope = 'personal'`,
      [status, pluginId, userId]
    );
  } else {
    await pool.execute(
      `UPDATE plugin_connections
       SET status = ?
       WHERE plugin_id = ? AND user_id = ? AND connection_scope = 'personal'`,
      [status, pluginId, userId]
    );
  }
}

async function refreshGmailAccessToken(
  user: AuthenticatedUser,
  ctx: GmailContext
): Promise<string> {
  const conn = ctx.connection;
  if (!conn || !conn.refreshTokenEncrypted) {
    await markConnectionStatus(ctx.pluginId, user.id, "expired");
    await logPluginAction({
      pluginId: ctx.pluginId,
      userId: user.id,
      action: "token_refresh",
      status: "failed",
      details: { reason: "missing_refresh_token" },
    });
    throw new GmailIntegrationError(
      "GMAIL_TOKEN_EXPIRED",
      401,
      "Your Gmail session expired and no refresh token is available. Please reconnect Gmail."
    );
  }

  const config = getGmailConfig();
  if (!config.configured) {
    throw new GmailIntegrationError(
      "GMAIL_NOT_CONFIGURED",
      503,
      "Google OAuth credentials are not configured in .env.local."
    );
  }

  let refreshToken: string;
  try {
    refreshToken = decryptToken(conn.refreshTokenEncrypted);
  } catch {
    await markConnectionStatus(ctx.pluginId, user.id, "error", true);
    throw new GmailIntegrationError(
      "GMAIL_TOKEN_INVALID",
      401,
      "Stored Gmail token could not be decrypted. Please reconnect Gmail."
    );
  }

  const params = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    const isRevoked =
      tokenData.error === "invalid_grant" || tokenData.error === "unauthorized_client";
    await markConnectionStatus(
      ctx.pluginId,
      user.id,
      isRevoked ? "expired" : "error",
      isRevoked
    );
    await logPluginAction({
      pluginId: ctx.pluginId,
      userId: user.id,
      action: "token_refresh",
      status: "failed",
      details: { error: tokenData.error || "refresh_failed" },
    });
    throw new GmailIntegrationError(
      isRevoked ? "GMAIL_REVOKED" : "GMAIL_REFRESH_FAILED",
      401,
      isRevoked
        ? "Gmail authorization was revoked or expired. Please reconnect your Gmail account."
        : tokenData.error_description || "Unable to refresh Gmail access token."
    );
  }

  const newAccessEncrypted = encryptToken(tokenData.access_token);
  const newRefreshEncrypted = tokenData.refresh_token
    ? encryptToken(tokenData.refresh_token)
    : null;
  const expiresAt =
    tokenData.expires_in && tokenData.expires_in > 0
      ? new Date(Date.now() + tokenData.expires_in * 1000)
      : null;

  await pool.execute(
    `UPDATE plugin_connections
     SET access_token_encrypted = ?,
         refresh_token_encrypted = COALESCE(?, refresh_token_encrypted),
         token_expires_at = ?,
         status = 'connected'
     WHERE plugin_id = ? AND user_id = ? AND connection_scope = 'personal'`,
    [newAccessEncrypted, newRefreshEncrypted, expiresAt, ctx.pluginId, user.id]
  );

  await logPluginAction({
    pluginId: ctx.pluginId,
    userId: user.id,
    action: "token_refresh",
    status: "success",
  });

  return tokenData.access_token;
}

export async function assertGmailReady(user: AuthenticatedUser): Promise<{
  ctx: GmailContext;
  accessToken: string;
}> {
  const ctx = await getGmailContext(user);

  if (ctx.pluginStatus === "disabled") {
    throw new GmailIntegrationError(
      "GMAIL_PLUGIN_DISABLED",
      403,
      "Gmail integration is currently disabled by administrators."
    );
  }

  if (!ctx.permissions.can_use) {
    throw new GmailIntegrationError(
      "GMAIL_FORBIDDEN",
      403,
      `Your role (${user.role}) does not have permission to use Gmail.`
    );
  }

  if (ctx.installStatus === "disabled") {
    throw new GmailIntegrationError(
      "GMAIL_USER_DISABLED",
      403,
      "Gmail plugin is disabled for your account. Enable it in My Plugins first."
    );
  }

  const conn = ctx.connection;
  if (!conn || conn.status === "disconnected") {
    throw new GmailIntegrationError(
      "GMAIL_NOT_CONNECTED",
      400,
      "Your Gmail account is not connected yet."
    );
  }

  if (conn.status === "expired" || conn.status === "error") {
    if (!conn.refreshTokenEncrypted) {
      throw new GmailIntegrationError(
        "GMAIL_EXPIRED",
        401,
        "Your Gmail authorization expired or was revoked. Please reconnect Gmail."
      );
    }
    const refreshed = await refreshGmailAccessToken(user, ctx);
    return { ctx, accessToken: refreshed };
  }

  const expiresMs = conn.expiresAt ? conn.expiresAt.getTime() : 0;
  const needsRefresh =
    !conn.accessTokenEncrypted || !expiresMs || expiresMs - Date.now() < 60_000;

  if (needsRefresh) {
    const refreshed = await refreshGmailAccessToken(user, ctx);
    return { ctx, accessToken: refreshed };
  }

  try {
    const token = decryptToken(conn.accessTokenEncrypted!);
    return { ctx, accessToken: token };
  } catch {
    const refreshed = await refreshGmailAccessToken(user, ctx);
    return { ctx, accessToken: refreshed };
  }
}

export async function revokeGmailConnection(user: AuthenticatedUser) {
  const ctx = await getGmailContext(user);
  if (!ctx.permissions.can_connect && !ctx.permissions.can_manage) {
    throw new GmailIntegrationError(
      "GMAIL_FORBIDDEN",
      403,
      `Your role (${user.role}) cannot disconnect Gmail.`
    );
  }

  let revokedAtGoogle = false;
  const conn = ctx.connection;
  if (conn) {
    const encryptedCandidate = conn.refreshTokenEncrypted || conn.accessTokenEncrypted;
    if (encryptedCandidate) {
      try {
        const token = decryptToken(encryptedCandidate);
        const revokeRes = await fetch(
          `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
          }
        );
        revokedAtGoogle = revokeRes.ok;
      } catch {
        // Still clear local tokens even if upstream revoke network call fails
      }
    }

    await markConnectionStatus(ctx.pluginId, user.id, "disconnected", true);
  }

  await logPluginAction({
    pluginId: ctx.pluginId,
    userId: user.id,
    action: "disconnect",
    status: "success",
    details: { revokedAtGoogle },
  });

  return { revokedAtGoogle };
}

async function gmailApiFetch<T>(
  user: AuthenticatedUser,
  path: string,
  init?: RequestInit
): Promise<{ data: T; ctx: GmailContext }> {
  const { ctx, accessToken } = await assertGmailReady(user);

  const callGoogle = (token: string) =>
    fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
      ...init,
      headers: {
        ...(init?.headers || {}),
        Authorization: `Bearer ${token}`,
      },
    });

  let res = await callGoogle(accessToken);

  if (res.status === 401) {
    const refreshed = await refreshGmailAccessToken(user, ctx);
    res = await callGoogle(refreshed);
  }

  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as {
      error?: { message?: string; status?: string };
    };
    const msg = errPayload.error?.message || `Gmail API error (${res.status})`;
    if (res.status === 401 || res.status === 403) {
      if (res.status === 401) {
        await markConnectionStatus(ctx.pluginId, user.id, "expired");
      }
      throw new GmailIntegrationError(
        res.status === 401 ? "GMAIL_UNAUTHORIZED" : "GMAIL_SCOPE_DENIED",
        res.status,
        res.status === 401
          ? "Gmail authorization expired or was revoked. Please reconnect Gmail."
          : `Gmail permission denied: ${msg}`
      );
    }
    throw new GmailIntegrationError("GMAIL_API_ERROR", 502, msg);
  }

  const data = (await res.json()) as T;
  return { data, ctx };
}

type RawHeader = { name?: string; value?: string };

type RawMimePart = {
  mimeType?: string;
  filename?: string;
  headers?: RawHeader[];
  body?: { data?: string; size?: number };
  parts?: RawMimePart[];
};

type RawGmailMessage = {
  id: string;
  threadId?: string;
  snippet?: string;
  labelIds?: string[];
  payload?: RawMimePart;
};

function getHeader(headers: RawHeader[] | undefined, name: string): string {
  if (!headers) return "";
  const match = headers.find((h) => h.name?.toLowerCase() === name.toLowerCase());
  return match?.value || "";
}

function decodeBase64Url(input: string | undefined): string {
  if (!input) return "";
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized, "base64").toString("utf8");
}

function extractParts(part: RawMimePart | undefined) {
  let textBody = "";
  let htmlBody = "";
  const attachments: Array<{ filename: string; mimeType: string; size: number }> = [];

  function walk(node: RawMimePart | undefined) {
    if (!node) return;
    if (node.filename && node.filename.trim().length > 0) {
      attachments.push({
        filename: node.filename,
        mimeType: node.mimeType || "application/octet-stream",
        size: node.body?.size || 0,
      });
    }
    if (node.mimeType === "text/plain" && node.body?.data && !textBody) {
      textBody = decodeBase64Url(node.body.data);
    } else if (node.mimeType === "text/html" && node.body?.data && !htmlBody) {
      htmlBody = decodeBase64Url(node.body.data);
    }
    if (Array.isArray(node.parts)) {
      for (const child of node.parts) walk(child);
    }
  }

  walk(part);
  if (!textBody && !htmlBody && part?.body?.data) {
    textBody = decodeBase64Url(part.body.data);
  }

  return { textBody, htmlBody, attachments };
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function searchGmailMessages(
  user: AuthenticatedUser,
  query: string,
  maxResults = 15
): Promise<GmailMessageSummary[]> {
  const safeLimit = Math.min(25, Math.max(1, maxResults));
  const searchParams = new URLSearchParams({ maxResults: String(safeLimit) });
  if (query.trim()) {
    searchParams.set("q", query.trim());
  }

  const { data: listData, ctx } = await gmailApiFetch<{
    messages?: Array<{ id: string; threadId: string }>;
  }>(user, `/messages?${searchParams.toString()}`);

  const refs = listData.messages || [];
  if (refs.length === 0) {
    await logPluginAction({
      pluginId: ctx.pluginId,
      userId: user.id,
      action: "search_messages",
      status: "success",
      details: { query: query.trim(), count: 0 },
    });
    return [];
  }

  const details = await Promise.all(
    refs.map(async (ref) => {
      const metaParams = new URLSearchParams({ format: "metadata" });
      for (const h of ["Subject", "From", "To", "Date"]) {
        metaParams.append("metadataHeaders", h);
      }
      const { data: msg } = await gmailApiFetch<RawGmailMessage>(
        user,
        `/messages/${encodeURIComponent(ref.id)}?${metaParams.toString()}`
      );
      const headers = msg.payload?.headers;
      return {
        id: msg.id,
        threadId: msg.threadId || ref.threadId,
        subject: getHeader(headers, "Subject") || "(No subject)",
        from: getHeader(headers, "From") || "(Unknown sender)",
        to: getHeader(headers, "To"),
        date: getHeader(headers, "Date"),
        snippet: msg.snippet || "",
        unread: Boolean(msg.labelIds?.includes("UNREAD")),
      };
    })
  );

  await logPluginAction({
    pluginId: ctx.pluginId,
    userId: user.id,
    action: "search_messages",
    status: "success",
    details: { query: query.trim(), count: details.length },
  });

  return details;
}

export async function getGmailMessageDetail(
  user: AuthenticatedUser,
  messageId: string
): Promise<GmailMessageDetail> {
  const { data: msg, ctx } = await gmailApiFetch<RawGmailMessage>(
    user,
    `/messages/${encodeURIComponent(messageId)}?format=full`
  );

  const headers = msg.payload?.headers;
  const { textBody, htmlBody, attachments } = extractParts(msg.payload);
  const plainFallback = textBody || (htmlBody ? stripHtmlTags(htmlBody) : msg.snippet || "");

  await logPluginAction({
    pluginId: ctx.pluginId,
    userId: user.id,
    action: "read_message",
    status: "success",
    details: { messageId: msg.id },
  });

  return {
    id: msg.id,
    threadId: msg.threadId || "",
    subject: getHeader(headers, "Subject") || "(No subject)",
    from: getHeader(headers, "From") || "(Unknown sender)",
    to: getHeader(headers, "To"),
    date: getHeader(headers, "Date"),
    snippet: msg.snippet || "",
    unread: Boolean(msg.labelIds?.includes("UNREAD")),
    textBody: plainFallback,
    htmlBody,
    attachments,
  };
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

function encodeRfc2047Subject(subject: string): string {
  const safe = sanitizeHeaderValue(subject);
  if (/^[\x20-\x7E]*$/.test(safe)) return safe;
  return `=?UTF-8?B?${Buffer.from(safe, "utf8").toString("base64")}?=`;
}

function buildRawMimeMessage(params: {
  to: string;
  subject: string;
  body: string;
}): string {
  const safeTo = sanitizeHeaderValue(params.to);
  const safeSubject = encodeRfc2047Subject(params.subject);

  const lines = [
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    params.body,
  ];

  return Buffer.from(lines.join("\r\n"), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export async function createGmailDraft(
  user: AuthenticatedUser,
  params: { to: string; subject: string; body: string }
) {
  const raw = buildRawMimeMessage(params);
  const { data, ctx } = await gmailApiFetch<{ id: string; message?: { id: string } }>(
    user,
    "/drafts",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: { raw } }),
    }
  );

  await logPluginAction({
    pluginId: ctx.pluginId,
    userId: user.id,
    action: "create_draft",
    status: "success",
    details: { draftId: data.id, to: sanitizeHeaderValue(params.to) },
  });

  return data;
}

export async function sendGmailMessage(
  user: AuthenticatedUser,
  params: { to: string; subject: string; body: string }
) {
  const raw = buildRawMimeMessage(params);
  const { data, ctx } = await gmailApiFetch<{ id: string; threadId?: string }>(
    user,
    "/messages/send",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw }),
    }
  );

  await logPluginAction({
    pluginId: ctx.pluginId,
    userId: user.id,
    action: "send_email",
    status: "success",
    details: { messageId: data.id, to: sanitizeHeaderValue(params.to) },
  });

  return data;
}
