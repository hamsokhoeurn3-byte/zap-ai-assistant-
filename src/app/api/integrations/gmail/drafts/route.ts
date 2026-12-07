import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { createGmailDraft, GmailIntegrationError } from "@/lib/gmail";

export const runtime = "nodejs";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json();
    const to = String(body.to || "").trim();
    const subject = String(body.subject || "").trim();
    const textBody = String(body.body || "").trim();

    if (!to || !EMAIL_REGEX.test(to)) {
      return NextResponse.json(
        { error: "Please enter a valid recipient email address." },
        { status: 400 }
      );
    }

    if (!subject || subject.length > 250) {
      return NextResponse.json(
        { error: "Subject is required and must be 250 characters or fewer." },
        { status: 400 }
      );
    }

    if (!textBody || textBody.length > 20000) {
      return NextResponse.json(
        { error: "Email body is required and must be 20,000 characters or fewer." },
        { status: 400 }
      );
    }

    const draft = await createGmailDraft(user, { to, subject, body: textBody });
    return NextResponse.json(
      {
        success: true,
        draftId: draft.id,
        message: "Draft saved to your Gmail account.",
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof GmailIntegrationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.httpStatus }
      );
    }
    console.error("Gmail create draft error:", error);
    return NextResponse.json(
      { error: "Unable to create Gmail draft." },
      { status: 500 }
    );
  }
}
