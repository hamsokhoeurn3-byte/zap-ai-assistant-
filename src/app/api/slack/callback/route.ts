import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { getAuthenticatedUser } from "@/lib/auth";
import { getSlackConfig, SLACK_STATE_COOKIE, upsertSlackConnection } from "@/lib/slack";

export const runtime = "nodejs";

function getStateSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET is missing or invalid.");
  }
  return new TextEncoder().encode(secret);
}

type SlackOAuthResponse = {
  ok: boolean;
  error?: string;
  team?: { id?: string; name?: string };
  authed_user?: {
    id?: string;
    scope?: string;
    access_token?: string;
  };
};

type SlackUserInfoResponse = {
  ok: boolean;
  user?: {
    real_name?: string;
    name?: string;
    profile?: {
      real_name?: string;
      display_name?: string;
      email?: string;
    };
  };
};

export async function GET(request: NextRequest) {
  const redirectWithStatus = (status: string, reason?: string) => {
    const target = new URL("/chat", request.url);
    target.searchParams.set("slack", status);
    if (reason) target.searchParams.set("reason", reason);
    const res = NextResponse.redirect(target);
    res.cookies.set(SLACK_STATE_COOKIE, "", {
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

    const oauthError = request.nextUrl.searchParams.get("error");
    if (oauthError) {
      return redirectWithStatus("error", oauthError);
    }

    const code = request.nextUrl.searchParams.get("code");
    const state = request.nextUrl.searchParams.get("state");
    const cookieNonce = request.cookies.get(SLACK_STATE_COOKIE)?.value;

    if (!code || !state || !cookieNonce) {
      return redirectWithStatus("error", "invalid_state");
    }

    const { payload } = await jwtVerify(state, getStateSecret());
    if (Number(payload.sub) !== user.id || payload.nonce !== cookieNonce) {
      return redirectWithStatus("error", "state_mismatch");
    }

    const config = getSlackConfig(request.nextUrl.origin);
    if (!config.configured) {
      return redirectWithStatus("not_configured");
    }

    const tokenParams = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      redirect_uri: config.redirectUri,
    });

    const tokenRes = await fetch("https://slack.com/api/oauth.v2.access", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenParams.toString(),
    });
    const tokenData = (await tokenRes.json()) as SlackOAuthResponse;

    const accessToken = tokenData.authed_user?.access_token;
    if (!tokenData.ok || !accessToken) {
      return redirectWithStatus("error", tokenData.error || "token_exchange_failed");
    }

    const externalUserId = tokenData.authed_user?.id || null;
    let accountName: string | null = null;
    let accountEmail: string | null = null;

    if (externalUserId) {
      const profileUrl = new URL("https://slack.com/api/users.info");
      profileUrl.searchParams.set("user", externalUserId);
      const profileRes = await fetch(profileUrl.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const profileData = (await profileRes.json()) as SlackUserInfoResponse;
      if (profileData.ok && profileData.user) {
        accountName =
          profileData.user.profile?.real_name ||
          profileData.user.real_name ||
          profileData.user.profile?.display_name ||
          profileData.user.name ||
          null;
        accountEmail = profileData.user.profile?.email || null;
      }
    }

    await upsertSlackConnection({
      userId: user.id,
      teamId: tokenData.team?.id || null,
      teamName: tokenData.team?.name || null,
      externalUserId,
      accountName,
      accountEmail,
      accessToken,
      scopes: tokenData.authed_user?.scope || null,
    });

    return redirectWithStatus("connected");
  } catch (error) {
    console.error("Slack OAuth callback error:", error);
    return redirectWithStatus("error", "callback_failed");
  }
}
