import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getSlackConnection } from "@/lib/slack";

export const runtime = "nodejs";

type SlackConversationsResponse = {
  ok: boolean;
  error?: string;
  channels?: Array<{
    id: string;
    name?: string;
    is_private?: boolean;
    is_member?: boolean;
  }>;
};

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const connection = await getSlackConnection(user.id);
    if (!connection) {
      return NextResponse.json(
        { error: "Your Slack account is not connected yet." },
        { status: 400 }
      );
    }

    const url = new URL("https://slack.com/api/conversations.list");
    url.searchParams.set("types", "public_channel,private_channel");
    url.searchParams.set("exclude_archived", "true");
    url.searchParams.set("limit", "200");

    const slackRes = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${connection.accessToken}` },
    });
    const data = (await slackRes.json()) as SlackConversationsResponse;

    if (!data.ok) {
      return NextResponse.json(
        { error: `Slack API error: ${data.error || "unknown_error"}` },
        { status: 502 }
      );
    }

    const channels = (data.channels || [])
      .filter((c) => Boolean(c.id && c.name))
      .map((c) => ({
        id: c.id,
        name: c.name as string,
        isPrivate: Boolean(c.is_private),
      }));

    return NextResponse.json({ channels });
  } catch (error) {
    console.error("Slack channels error:", error);
    return NextResponse.json(
      { error: "Unable to load Slack channels." },
      { status: 500 }
    );
  }
}
