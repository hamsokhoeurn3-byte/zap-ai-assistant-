import type { RowDataPacket } from "mysql2";
import pool from "@/lib/db";
import { decryptToken, encryptToken } from "@/lib/crypto";

const SLACK_PROVIDER = "slack";

export const SLACK_STATE_COOKIE = "zap_slack_oauth_state";

export const SLACK_USER_SCOPES = [
  "chat:write",
  "channels:read",
  "groups:read",
  "im:read",
  "mpim:read",
  "users:read",
  "users:read.email",
].join(",");

interface SlackIntegrationRow extends RowDataPacket {
  team_id: string | null;
  team_name: string | null;
  external_user_id: string | null;
  account_name: string | null;
  account_email: string | null;
  access_token: string;
  scopes: string | null;
  updated_at: string;
}

export type SlackPublicConnection = {
  teamId: string | null;
  teamName: string | null;
  externalUserId: string | null;
  accountName: string | null;
  accountEmail: string | null;
  scopes: string | null;
  updatedAt: string;
};

export function getSlackConfig(requestOrigin?: string) {
  const clientId = (process.env.SLACK_CLIENT_ID || "").trim();
  const clientSecret = (process.env.SLACK_CLIENT_SECRET || "").trim();
  const redirectUri =
    (process.env.SLACK_REDIRECT_URI || "").trim() ||
    (requestOrigin ? `${requestOrigin}/api/slack/callback` : "http://localhost:3000/api/slack/callback");

  return {
    clientId,
    clientSecret,
    redirectUri,
    configured: Boolean(clientId && clientSecret),
  };
}

export { encryptToken, decryptToken };

export async function getSlackConnection(userId: number): Promise<
  (SlackPublicConnection & { accessToken: string }) | null
> {
  const [rows] = await pool.execute<SlackIntegrationRow[]>(
    `SELECT team_id, team_name, external_user_id, account_name, account_email,
            access_token, scopes, updated_at
     FROM user_integrations
     WHERE user_id = ? AND provider = ?
     LIMIT 1`,
    [userId, SLACK_PROVIDER]
  );

  const row = rows[0];
  if (!row) return null;

  return {
    teamId: row.team_id,
    teamName: row.team_name,
    externalUserId: row.external_user_id,
    accountName: row.account_name,
    accountEmail: row.account_email,
    scopes: row.scopes,
    updatedAt: row.updated_at,
    accessToken: decryptToken(row.access_token),
  };
}

export async function upsertSlackConnection(params: {
  userId: number;
  teamId: string | null;
  teamName: string | null;
  externalUserId: string | null;
  accountName: string | null;
  accountEmail: string | null;
  accessToken: string;
  scopes: string | null;
}) {
  const encryptedToken = encryptToken(params.accessToken);

  await pool.execute(
    `INSERT INTO user_integrations (
       user_id, provider, team_id, team_name, external_user_id,
       account_name, account_email, access_token, scopes
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       team_id = VALUES(team_id),
       team_name = VALUES(team_name),
       external_user_id = VALUES(external_user_id),
       account_name = VALUES(account_name),
       account_email = VALUES(account_email),
       access_token = VALUES(access_token),
       scopes = VALUES(scopes)`,
    [
      params.userId,
      SLACK_PROVIDER,
      params.teamId,
      params.teamName,
      params.externalUserId,
      params.accountName,
      params.accountEmail,
      encryptedToken,
      params.scopes,
    ]
  );
}

export async function deleteSlackConnection(userId: number) {
  await pool.execute(
    `DELETE FROM user_integrations WHERE user_id = ? AND provider = ?`,
    [userId, SLACK_PROVIDER]
  );
}
