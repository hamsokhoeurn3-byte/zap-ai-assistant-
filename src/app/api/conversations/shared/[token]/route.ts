import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getSharedConversationByToken } from "@/lib/conversations";

export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { token } = await context.params;
    const data = await getSharedConversationByToken(token);
    if (!data) {
      return NextResponse.json(
        { error: "Shared conversation link is invalid or was revoked." },
        { status: 404 }
      );
    }

    return NextResponse.json(data);
  } catch (error) {
    console.error("Load shared conversation error:", error);
    return NextResponse.json(
      { error: "Unable to load shared conversation." },
      { status: 500 }
    );
  }
}
