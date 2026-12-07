import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from "@google/genai";
import { NextResponse } from "next/server";
import { getAuthenticatedUser, type AuthenticatedUser } from "@/lib/auth";
import {
  getUploadDir,
  MAX_GEMINI_INLINE_BYTES,
  sanitizeAttachmentsInput,
  STORED_FILENAME_REGEX,
  type MediaAttachment,
} from "@/lib/attachments";
import {
  parseConversationId,
  saveChatTurn,
  verifyConversationOwnership,
} from "@/lib/conversations";
import {
  createGmailDraft,
  getGmailContext,
  getGmailMessageDetail,
  searchGmailMessages,
} from "@/lib/gmail";
import { zapKnowledge } from "@/lib/knowledge";

export const runtime = "nodejs";

type ChatMessage = {
  role: "user" | "model";
  text: string;
  attachments?: MediaAttachment[];
};

const GMAIL_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "search_gmail_messages",
    description:
      "Search or list emails from the user's connected Gmail inbox. Pass empty string query '' to fetch recent emails.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description:
            "Gmail search query (e.g. 'is:unread', 'from:booking.com', 'invoice', or '' for recent messages).",
        },
        maxResults: {
          type: Type.INTEGER,
          description: "Maximum number of emails to return (1 to 15). Defaults to 8.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "read_gmail_message",
    description:
      "Read the full body, subject, sender, recipient, and attachment list of a specific Gmail message by ID.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        messageId: {
          type: Type.STRING,
          description: "Gmail message ID from search_gmail_messages.",
        },
      },
      required: ["messageId"],
    },
  },
  {
    name: "create_gmail_draft",
    description:
      "Create an email draft inside the user's connected Gmail Drafts folder so they can review and send it from Gmail or the /gmail tab.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        to: {
          type: Type.STRING,
          description: "Recipient email address.",
        },
        subject: {
          type: Type.STRING,
          description: "Email subject line.",
        },
        body: {
          type: Type.STRING,
          description: "Plain-text email body content.",
        },
      },
      required: ["to", "subject", "body"],
    },
  },
];

async function executeGmailTool(
  user: AuthenticatedUser,
  name: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  try {
    if (name === "search_gmail_messages") {
      const query = typeof args.query === "string" ? args.query : "";
      const rawMax = Number(args.maxResults);
      const maxResults = Number.isFinite(rawMax)
        ? Math.min(15, Math.max(1, Math.trunc(rawMax)))
        : 8;
      const messages = await searchGmailMessages(user, query, maxResults);
      return { count: messages.length, messages };
    }

    if (name === "read_gmail_message") {
      const messageId = String(args.messageId || "").trim();
      if (!messageId) return { error: "Missing messageId parameter." };
      const detail = await getGmailMessageDetail(user, messageId);
      return {
        id: detail.id,
        threadId: detail.threadId,
        subject: detail.subject,
        from: detail.from,
        to: detail.to,
        date: detail.date,
        unread: detail.unread,
        textBody: detail.textBody.slice(0, 8000),
        attachments: detail.attachments,
      };
    }

    if (name === "create_gmail_draft") {
      const to = String(args.to || "").trim();
      const subject = String(args.subject || "").trim();
      const body = String(args.body || "").trim();
      if (!to || !subject || !body) {
        return { error: "Recipient (to), subject, and body are all required." };
      }
      const created = await createGmailDraft(user, { to, subject, body });
      return {
        success: true,
        draftId: created.id,
        note: "Draft saved in Gmail Drafts. User must review and confirm send in Gmail or /gmail.",
      };
    }

    return { error: `Unknown tool: ${name}` };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Gmail tool execution failed.",
    };
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "Gemini API key is not configured. Add it to .env.local and restart the app." },
        { status: 503 }
      );
    }

    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || !("messages" in body) || !Array.isArray(body.messages)) {
      return NextResponse.json({ error: "Invalid request. Expected a messages array." }, { status: 400 });
    }

    const voiceMode = "voiceMode" in body && body.voiceMode === true;
    const rawConversationId =
      "conversationId" in body ? body.conversationId : undefined;
    const conversationId = parseConversationId(rawConversationId);

    if (
      rawConversationId !== undefined &&
      rawConversationId !== null &&
      rawConversationId !== "" &&
      conversationId === null
    ) {
      return NextResponse.json({ error: "Invalid conversation ID." }, { status: 400 });
    }

    if (conversationId !== null) {
      const existing = await verifyConversationOwnership(conversationId, user.id);
      if (!existing) {
        return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
      }
    }

    const rawMessages = body.messages as ChatMessage[];
    if (rawMessages.length < 1 || rawMessages.length > 24) {
      return NextResponse.json({ error: "Please send between 1 and 24 messages." }, { status: 400 });
    }

    const messages = rawMessages.map((m) => ({
      role: m?.role,
      text: typeof m?.text === "string" ? m.text : "",
      attachments: sanitizeAttachmentsInput(m?.attachments),
    }));

    const valid = messages.every(
      (m) =>
        (m.role === "user" || m.role === "model") &&
        m.text.length <= 6000 &&
        (m.text.trim().length > 0 || m.attachments.length > 0)
    );
    if (!valid || messages[messages.length - 1]?.role !== "user") {
      return NextResponse.json(
        { error: "Message format is invalid. The last message must be from the user." },
        { status: 400 }
      );
    }

    let gmailReady = false;
    let gmailEmail: string | null = null;
    try {
      const gmailCtx = await getGmailContext(user);
      gmailReady =
        gmailCtx.pluginStatus !== "disabled" &&
        gmailCtx.installStatus !== "disabled" &&
        gmailCtx.permissions.can_use &&
        gmailCtx.connection?.status === "connected";
      gmailEmail = gmailCtx.connection?.email ?? null;
    } catch {
      gmailReady = false;
    }

    const gmailPromptSection = gmailReady
      ? `\n\nGMAIL INTEGRATION CONNECTED (${gmailEmail || "connected Google account"}):\nYou have live Gmail tools available (search_gmail_messages, read_gmail_message, create_gmail_draft). Use them whenever the user asks to check, search, summarize, read, reply to, or draft emails from their Gmail account. For safety, create drafts via create_gmail_draft rather than claiming an email was sent automatically, and let the user know they can review and send the draft in Gmail or the /gmail tab.`
      : `\n\nGMAIL INTEGRATION STATUS:\nThis user has not connected their Gmail account yet (connection status: not connected). If they ask you to read, check, search, or send emails from their Gmail account, clearly tell them to open the GMAIL tab (/gmail) and click Connect Gmail to link their Google account first.`;

    const systemInstruction = `${zapKnowledge}${gmailPromptSection}${
      voiceMode
        ? "\n\nVOICE MODE ACTIVE:\nYou are speaking aloud like a calm, crisp, helpful AI voice assistant (similar to Jarvis). Keep responses concise, natural, and conversational without markdown symbols, bullet lists, or separator lines like === unless the user explicitly asks for a Slack draft."
        : ""
    }`;

    const lastHasAttachments = (messages[messages.length - 1]?.attachments.length ?? 0) > 0;
    const uploadDir = lastHasAttachments ? await getUploadDir() : null;
    const conversationContents: Content[] = await Promise.all(
      messages.map(async (m, idx) => {
        const parts: Part[] = [];
        const isLastMessage = idx === messages.length - 1;

        if (isLastMessage && m.attachments.length > 0 && uploadDir) {
          for (const att of m.attachments) {
            if (!STORED_FILENAME_REGEX.test(att.storedName)) continue;
            const filePath = path.join(uploadDir, att.storedName);
            try {
              const info = await stat(filePath);
              if (info.size > MAX_GEMINI_INLINE_BYTES) {
                parts.push({
                  text: `[Attached ${att.kind}: ${att.name} (${Math.round(
                    info.size / (1024 * 1024)
                  )} MB — too large for direct inline model inspection)]`,
                });
                continue;
              }
              const bytes = await readFile(filePath);
              parts.push({
                inlineData: {
                  mimeType: att.mimeType,
                  data: bytes.toString("base64"),
                },
              });
            } catch {
              parts.push({ text: `[Attached ${att.kind}: ${att.name}]` });
            }
          }
        } else if (m.attachments.length > 0) {
          parts.push({
            text: m.attachments.map((a) => `[Attached ${a.kind}: ${a.name}]`).join(" "),
          });
        }

        const promptText =
          m.text.trim() ||
          (isLastMessage && m.attachments.length > 0
            ? "Please review and describe the attached media."
            : "");
        if (promptText) {
          parts.push({ text: promptText });
        }

        return { role: m.role, parts };
      })
    );

    const modelName = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const ai = new GoogleGenAI({ apiKey });
    const generateConfig = {
      systemInstruction,
      temperature: 0.35,
      maxOutputTokens: 1800,
      ...(gmailReady ? { tools: [{ functionDeclarations: GMAIL_TOOL_DECLARATIONS }] } : {}),
    };

    let result = await ai.models.generateContent({
      model: modelName,
      contents: conversationContents,
      config: generateConfig,
    });

    if (gmailReady) {
      for (let round = 0; round < 4; round++) {
        const calls = result.functionCalls;
        if (!calls || calls.length === 0) break;

        const modelContent = result.candidates?.[0]?.content;
        if (modelContent) {
          conversationContents.push(modelContent);
        }

        const responseParts: Part[] = [];
        for (const call of calls) {
          const toolOutput = await executeGmailTool(
            user,
            call.name || "",
            (call.args || {}) as Record<string, unknown>
          );
          responseParts.push({
            functionResponse: {
              name: call.name || "",
              ...(call.id ? { id: call.id } : {}),
              response: { output: toolOutput },
            },
          });
        }

        conversationContents.push({ role: "user", parts: responseParts });
        result = await ai.models.generateContent({
          model: modelName,
          contents: conversationContents,
          config: generateConfig,
        });
      }
    }

    const reply = result.text || "Gemini did not return text. Please try again.";
    const lastMessage = messages[messages.length - 1];
    const lastUserMessage = lastMessage.text.trim();

    const saved = await saveChatTurn({
      userId: user.id,
      conversationId,
      userText: lastUserMessage,
      userAttachments: lastMessage.attachments,
      modelText: reply,
    });

    return NextResponse.json({
      reply,
      conversationId: saved.conversationId,
      title: saved.title,
    });
  } catch (error: unknown) {
    const err = error as {
      message?: string;
      status?: number;
      code?: string;
    };

    console.error("Gemini diagnostic:", err);

    return NextResponse.json(
      {
        error: err.message || "Unknown Gemini error",
        status: err.status || 500,
        code: err.code || "UNKNOWN",
      },
      { status: 500 }
    );
  }
}
