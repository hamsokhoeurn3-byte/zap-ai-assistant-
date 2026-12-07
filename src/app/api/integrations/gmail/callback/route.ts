import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  GMAIL_STATE_COOKIE,
  getGmailConfig,
  getGmailContext,
  upsertGmailConnection,
} from "@/lib/gmail";
import { logPluginAction } from "@/lib/plugins";

export const runtime = "nodejs";

function getStateSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET is missing or invalid.");
  }
  return new TextEncoder().encode(secret);
}

function sanitizeReturnTo(raw: unknown): string {
  if (raw === "/plugins" || raw === "/my-plugins" || raw === "/gmail") {
    return raw;
  }
  return "/gmail";
}

export async function GET(request: NextRequest) {
  let returnTo = "/gmail";

  const redirectWithStatus = (status: string, reason?: string) => {
    const target = new URL(returnTo, request.url);
    target.searchParams.set("gmail", status);
    if (reason) target.searchParams.set("reason", reason);
    const res = NextResponse.redirect(target);
    res.cookies.set(GMAIL_STATE_COOKIE, "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return res;
  };

  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.redirect(new URL("/login", request.url));
    }

    const ctx = await getGmailContext(user);
    if (!ctx.permissions.can_connect && !ctx.permissions.can_manage) {
      await logPluginAction({
        pluginId: ctx.pluginId,
        userId: user.id,
        action: "oauth_callback",
        status: "failed",
        details: { reason: "permission_denied", role: user.role },
      });
      return redirectWithStatus("error", "permission_denied");
    }

    const state = request.nextUrl.searchParams.get("state");
    const cookieNonce = request.cookies.get(GMAIL_STATE_COOKIE)?.value;

    if (!state || !cookieNonce) {
      await logPluginAction({
        pluginId: ctx.pluginId,
        userId: user.id,
        action: "oauth_callback",
        status: "failed",
        details: { reason: "missing_state" },
      });
      return redirectWithStatus("error", "invalid_state");
    }

    const { payload } = await jwtVerify(state, getStateSecret());
    returnTo = sanitizeReturnTo(payload.returnTo);

    if (Number(payload.sub) !== user.id || payload.nonce !== cookieNonce) {
      await logPluginAction({
        pluginId: ctx.pluginId,
        userId: user.id,
        action: "oauth_callback",
        status: "failed",
        details: { reason: "state_mismatch" },
      });
      return redirectWithStatus("error", "state_mismatch");
    }

    const oauthError = request.nextUrl.searchParams.get("error");
    if (oauthError) {
      await logPluginAction({
        pluginId: ctx.pluginId,
        userId: user.id,
        action: "oauth_callback",
        status: "failed",
        details: { reason: oauthError },
      });
      return redirectWithStatus("error", oauthError);
    }

    const code = request.nextUrl.searchParams.get("code");
    if (!code) {
      return redirectWithStatus("error", "missing_code");
    }

    const config = getGmailConfig(request.nextUrl.origin);
    if (!config.configured) {
      return redirectWithStatus("not_configured");
    }

    const tokenParams = new URLSearchParams({
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    });

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenParams.toString(),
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
      await logPluginAction({
        pluginId: ctx.pluginId,
        userId: user.id,
        action: "oauth_callback",
        status: "failed",
        details: { error: tokenData.error || "token_exchange_failed" },
      });
      return redirectWithStatus("error", tokenData.error || "token_exchange_failed");
    }

    const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const userInfo = (await userInfoRes.json().catch(() => ({}))) as {
      id?: string;
      email?: string;
    };

    if (!userInfoRes.ok || !userInfo.email) {
      await logPluginAction({
        pluginId: ctx.pluginId,
        userId: user.id,
        action: "oauth_callback",
        status: "failed",
        details: { reason: "userinfo_failed" },
      });
      return redirectWithStatus("error", "unable_to_read_google_email");
    }

    const grantedScopes = (tokenData.scope || "").split(/\s+/).filter(Boolean);

    await upsertGmailConnection({
      pluginId: ctx.pluginId,
      userId: user.id,
      canInstall: ctx.permissions.can_install,
      email: userInfo.email,
      externalAccountId: userInfo.id || null,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || null,
      expiresInSeconds: tokenData.expires_in ?? null,
      scopes: grantedScopes,
    });

    await logPluginAction({
      pluginId: ctx.pluginId,
      userId: user.id,
      action: "connect",
      status: "success",
      details: { email: userInfo.email, hasRefreshToken: Boolean(tokenData.refresh_token) },
    });

    return redirectWithStatus("connected");
  } catch (error) {
    console.error("Gmail OAuth callback error:", error);
    return redirectWithStatus("error", "callback_failed");
  }
}
