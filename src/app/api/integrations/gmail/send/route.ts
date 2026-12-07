import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";
import { GmailIntegrationError, sendGmailMessage } from "@/lib/gmail";

export const runtime = "nodejs";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const body = await request.json();
    const confirmed = body.confirmed === true;
    const to = String(body.to || "").trim();
    const subject = String(body.subject || "").trim();
    const textBody = String(body.body || "").trim();

    if (!confirmed) {
      return NextResponse.json(
        { error: "Explicit user confirmation is required before sending an email." },
        { status: 400 }
      );
    }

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

    const sent = await sendGmailMessage(user, { to, subject, body: textBody });
    return NextResponse.json({
      success: true,
      messageId: sent.id,
      message: `Email sent to ${to}.`,
    });
  } catch (error) {
    if (error instanceof GmailIntegrationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.httpStatus }
      );
    }
    console.error("Gmail send email error:", error);
    return NextResponse.json(
      { error: "Unable to send Gmail message." },
      { status: 500 }
    );
  }
}
