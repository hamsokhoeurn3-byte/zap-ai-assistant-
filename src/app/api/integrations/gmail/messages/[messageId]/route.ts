import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { getGmailMessageDetail, GmailIntegrationError } from "@/lib/gmail";

export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ messageId: string }> }
) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { messageId } = await context.params;
    const trimmedId = (messageId || "").trim();
    if (!trimmedId || !/^[A-Za-z0-9_-]+$/.test(trimmedId)) {
      return NextResponse.json({ error: "Invalid Gmail message ID." }, { status: 400 });
    }

    const message = await getGmailMessageDetail(user, trimmedId);
    return NextResponse.json({ message });
  } catch (error) {
    if (error instanceof GmailIntegrationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.httpStatus }
      );
    }
    console.error("Gmail read message error:", error);
    return NextResponse.json(
      { error: "Unable to read Gmail message." },
      { status: 500 }
    );
  }
}
