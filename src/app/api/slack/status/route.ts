import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getSlackConfig, getSlackConnection } from "@/lib/slack";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const config = getSlackConfig(request.nextUrl.origin);
    const connection = await getSlackConnection(user.id);

    return NextResponse.json({
      configured: config.configured,
      redirectUri: config.redirectUri,
      connected: Boolean(connection),
      connection: connection
        ? {
            teamId: connection.teamId,
            teamName: connection.teamName,
            externalUserId: connection.externalUserId,
            accountName: connection.accountName,
            accountEmail: connection.accountEmail,
            scopes: connection.scopes,
            updatedAt: connection.updatedAt,
          }
        : null,
    });
  } catch (error) {
    console.error("Slack status error:", error);
    return NextResponse.json(
      { error: "Unable to load Slack connection status." },
      { status: 500 }
    );
  }
}
