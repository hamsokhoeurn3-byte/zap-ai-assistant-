import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { SignJWT } from "jose";
import { getAuthenticatedUser } from "@/lib/auth";
import { getSlackConfig, SLACK_STATE_COOKIE, SLACK_USER_SCOPES } from "@/lib/slack";

export const runtime = "nodejs";

function getStateSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET is missing or invalid.");
  }
  return new TextEncoder().encode(secret);
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.redirect(new URL("/login", request.url));
    }

    const config = getSlackConfig(request.nextUrl.origin);
    if (!config.configured) {
      return NextResponse.redirect(
        new URL("/?slack=not_configured", request.url)
      );
    }

    const nonce = crypto.randomBytes(16).toString("hex");
    const stateToken = await new SignJWT({ nonce })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(String(user.id))
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(getStateSecret());

    const authorizeUrl = new URL("https://slack.com/oauth/v2/authorize");
    authorizeUrl.searchParams.set("client_id", config.clientId);
    authorizeUrl.searchParams.set("user_scope", SLACK_USER_SCOPES);
    authorizeUrl.searchParams.set("redirect_uri", config.redirectUri);
    authorizeUrl.searchParams.set("state", stateToken);

    const response = NextResponse.redirect(authorizeUrl);
    response.cookies.set(SLACK_STATE_COOKIE, nonce, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    });

    return response;
  } catch (error) {
    console.error("Slack OAuth connect error:", error);
    return NextResponse.redirect(new URL("/?slack=error", request.url));
  }
}
