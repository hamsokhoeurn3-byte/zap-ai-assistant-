import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getSlackConnection } from "@/lib/slack";

export const runtime = "nodejs";

type SlackPostMessageResponse = {
  ok: boolean;
  error?: string;
  ts?: string;
  channel?: string;
};

export async function POST(request: NextRequest) {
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

    const body = await request.json();
    const channelId = String(body.channelId || "").trim();
    const text = String(body.text || "").trim();

    if (!channelId || !text) {
      return NextResponse.json(
        { error: "Channel and message text are required." },
        { status: 400 }
      );
    }

    if (text.length > 4000) {
      return NextResponse.json(
        { error: "Slack message must be 4000 characters or fewer." },
        { status: 400 }
      );
    }

    const slackRes = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connection.accessToken}`,
        "Content-Type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        channel: channelId,
        text,
      }),
    });

    const data = (await slackRes.json()) as SlackPostMessageResponse;
    if (!data.ok) {
      return NextResponse.json(
        { error: `Slack API error: ${data.error || "unable_to_send"}` },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      channel: data.channel,
      ts: data.ts,
    });
  } catch (error) {
    console.error("Slack send error:", error);
    return NextResponse.json(
      { error: "Unable to send message to Slack." },
      { status: 500 }
    );
  }
}
