import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import {
  assertGmailReady,
  getGmailConfig,
  getGmailContext,
  GmailIntegrationError,
} from "@/lib/gmail";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const config = getGmailConfig(request.nextUrl.origin);
    const shouldVerify = request.nextUrl.searchParams.get("verify") === "1";

    let ctx = await getGmailContext(user);
    let verifyError: string | null = null;

    if (shouldVerify && ctx.connection?.status === "connected") {
      try {
        await assertGmailReady(user);
        ctx = await getGmailContext(user);
      } catch (err) {
        ctx = await getGmailContext(user);
        verifyError =
          err instanceof GmailIntegrationError
            ? err.message
            : "Unable to verify Gmail token.";
      }
    }

    const conn = ctx.connection;
    const isConnected = conn?.status === "connected";

    return NextResponse.json({
      configured: config.configured,
      redirectUri: config.redirectUri,
      pluginStatus: ctx.pluginStatus,
      installStatus: ctx.installStatus,
      permissions: ctx.permissions,
      connected: isConnected,
      verifyError,
      connection: conn
        ? {
            status: conn.status,
            email: conn.email,
            scopes: conn.scopes,
            expiresAt: conn.expiresAt ? conn.expiresAt.toISOString() : null,
            updatedAt: conn.updatedAt,
          }
        : {
            status: "disconnected",
            email: null,
            scopes: [],
            expiresAt: null,
            updatedAt: null,
          },
    });
  } catch (error) {
    if (error instanceof GmailIntegrationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.httpStatus }
      );
    }
    console.error("Gmail status error:", error);
    return NextResponse.json(
      { error: "Unable to load Gmail integration status." },
      { status: 500 }
    );
  }
}
