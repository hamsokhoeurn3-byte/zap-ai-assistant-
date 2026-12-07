import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { GmailIntegrationError, searchGmailMessages } from "@/lib/gmail";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const q = request.nextUrl.searchParams.get("q") || "";
    const maxRaw = Number(request.nextUrl.searchParams.get("maxResults") || 15);
    const maxResults = Number.isFinite(maxRaw) ? maxRaw : 15;

    const messages = await searchGmailMessages(user, q, maxResults);
    return NextResponse.json({ messages });
  } catch (error) {
    if (error instanceof GmailIntegrationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.httpStatus }
      );
    }
    console.error("Gmail search messages error:", error);
    return NextResponse.json(
      { error: "Unable to search Gmail messages." },
      { status: 500 }
    );
  }
}
