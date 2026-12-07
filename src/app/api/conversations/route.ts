import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { listConversationsForUser } from "@/lib/conversations";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const includeArchived = request.nextUrl.searchParams.get("includeArchived") === "1";
    const conversations = await listConversationsForUser(user.id, 80, includeArchived);
    return NextResponse.json({ conversations });
  } catch (error) {
    console.error("List conversations error:", error);
    return NextResponse.json(
      { error: "Unable to load recent conversations." },
      { status: 500 }
    );
  }
}
