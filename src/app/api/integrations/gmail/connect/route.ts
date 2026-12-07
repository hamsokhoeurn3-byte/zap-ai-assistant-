import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { SignJWT } from "jose";
import { getAuthenticatedUser } from "@/lib/auth";
import { GMAIL_SCOPES, GMAIL_STATE_COOKIE, getGmailConfig, getGmailContext } from "@/lib/gmail";
import { logPluginAction } from "@/lib/plugins";

export const runtime = "nodejs";

function getStateSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET is missing or invalid.");
  }
  return new TextEncoder().encode(secret);
}

function getSafeReturnTo(raw: string | null): string {
  if (!raw) return "/gmail";
  if (raw === "/plugins" || raw === "/my-plugins" || raw === "/gmail") {
    return raw;
  }
  return "/gmail";
}

export async function GET(request: NextRequest) {
  const returnTo = getSafeReturnTo(request.nextUrl.searchParams.get("returnTo"));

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
        action: "oauth_connect_start",
        status: "failed",
        details: { reason: "permission_denied", role: user.role },
      });
      const deniedUrl = new URL(returnTo, request.url);
      deniedUrl.searchParams.set("gmail", "error");
      deniedUrl.searchParams.set("reason", "permission_denied");
      return NextResponse.redirect(deniedUrl);
    }

    const config = getGmailConfig(request.nextUrl.origin);
    if (!config.configured) {
      const notConfiguredUrl = new URL(returnTo, request.url);
      notConfiguredUrl.searchParams.set("gmail", "not_configured");
      return NextResponse.redirect(notConfiguredUrl);
    }

    const nonce = crypto.randomBytes(16).toString("hex");
    const stateToken = await new SignJWT({ nonce, returnTo })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(String(user.id))
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(getStateSecret());

    const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.searchParams.set("client_id", config.clientId);
    authUrl.searchParams.set("redirect_uri", config.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("scope", GMAIL_SCOPES.join(" "));
    authUrl.searchParams.set("access_type", "offline");
    authUrl.searchParams.set("prompt", "consent");
    authUrl.searchParams.set("include_granted_scopes", "true");
    authUrl.searchParams.set("state", stateToken);

    await logPluginAction({
      pluginId: ctx.pluginId,
      userId: user.id,
      action: "oauth_connect_start",
      status: "pending",
    });

    const response = NextResponse.redirect(authUrl);
    response.cookies.set(GMAIL_STATE_COOKIE, nonce, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    return response;
  } catch (error) {
    console.error("Gmail OAuth connect error:", error);
    const errUrl = new URL(returnTo, request.url);
    errUrl.searchParams.set("gmail", "error");
    errUrl.searchParams.set("reason", "oauth_init_failed");
    return NextResponse.redirect(errUrl);
  }
}
