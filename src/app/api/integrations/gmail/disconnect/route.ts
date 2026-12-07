import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { GmailIntegrationError, revokeGmailConnection } from "@/lib/gmail";

export const runtime = "nodejs";

export async function POST() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const { revokedAtGoogle } = await revokeGmailConnection(user);

    return NextResponse.json({
      success: true,
      revokedAtGoogle,
      message: revokedAtGoogle
        ? "Gmail disconnected and Google authorization revoked."
        : "Gmail disconnected from ZAP AI.",
    });
  } catch (error) {
    if (error instanceof GmailIntegrationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.httpStatus }
      );
    }
    console.error("Gmail disconnect error:", error);
    return NextResponse.json(
      { error: "Unable to disconnect Gmail." },
      { status: 500 }
    );
  }
}
