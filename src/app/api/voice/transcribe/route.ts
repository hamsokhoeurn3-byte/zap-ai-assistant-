import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth";

export const runtime = "nodejs";

const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "Gemini API key is not configured in .env.local." },
        { status: 503 }
      );
    }

    const formData = await request.formData();
    const audioEntry = formData.get("audio");
    if (!(audioEntry instanceof File)) {
      return NextResponse.json(
        { error: "No audio recording was provided." },
        { status: 400 }
      );
    }

    if (audioEntry.size <= 0 || audioEntry.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Audio recording is empty or exceeds the 10 MB limit." },
        { status: 400 }
      );
    }

    const rawMime = (audioEntry.type || "audio/webm").split(";")[0].trim().toLowerCase();
    const mimeType = rawMime.startsWith("audio/") ? rawMime : "audio/webm";
    const buffer = Buffer.from(await audioEntry.arrayBuffer());

    const ai = new GoogleGenAI({ apiKey });
    const result = await ai.models.generateContent({
      model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType,
                data: buffer.toString("base64"),
              },
            },
            {
              text: "Transcribe the spoken words in this audio accurately into plain text. Return ONLY the transcript with no quotes, labels, or commentary. If there is only silence or background noise with no clear speech, return an empty string.",
            },
          ],
        },
      ],
      config: {
        temperature: 0,
        maxOutputTokens: 500,
      },
    });

    const text = String(result.text || "").trim();
    return NextResponse.json({ text });
  } catch (error) {
    console.error("Voice transcribe error:", error);
    return NextResponse.json(
      { error: "Unable to transcribe audio right now." },
      { status: 500 }
    );
  }
}
