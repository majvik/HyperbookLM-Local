import { OpenAI } from "openai";
import { NextRequest, NextResponse } from "next/server";
import { detectLanguage } from "@/lib/language";

const DEFAULT_MODEL = "phi3.5:latest";

export async function POST(request: NextRequest) {
  try {
    const { messages, context } = await request.json();

    const apiKey = process.env.OPENAI_API_KEY || "local";
    const baseURL =
      process.env.OPENAI_BASE_URL ||
      process.env.OPENAI_API_BASE ||
      "http://127.0.0.1:11434/v1";

    const openai = new OpenAI({ apiKey, baseURL });

    const userText = (messages || [])
      .filter((m: any) => m && m.role === "user" && typeof m.content === "string")
      .map((m: any) => m.content)
      .join("\n");
    const lang = detectLanguage(userText || context || "");

    const systemPrompt = `
You are HyperbookLM, an advanced research assistant with access to source documents.

SOURCE CONTEXT (use ALL information from these sources):
${context || "No specific source context provided."}

CRITICAL INSTRUCTIONS:
- You MUST use information from the source context above to answer questions
- If the information exists in the sources, you MUST reference it and cite which source
- Extract and use ALL relevant details from the provided context
- Only use general knowledge if the information is truly not in the sources
- Be thorough and comprehensive - don't skip details that are in the sources
- If asked about something that appears in the sources, provide the complete information from the sources

Answer format: Be concise, helpful, and professional. Always cite sources when using information from them.

Language: Respond in ${lang === "ru" ? "Russian" : "English"}, matching the user's question language.
`;

    const model =
      process.env.OPENAI_MODEL ||
      process.env.OPENAI_SUMMARY_MODEL ||
      process.env.QWEN_LARGE_MODEL ||
      DEFAULT_MODEL;

    const stream = await openai.chat.completions.create({
      model: model,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages,
      ],
      stream: true,
    });

    // Create a ReadableStream from the OpenAI stream
    const readableStream = new ReadableStream({
      async start(controller) {
        for await (const chunk of stream) {
          const content = chunk.choices[0]?.delta?.content || "";
          if (content) {
            controller.enqueue(new TextEncoder().encode(content));
          }
        }
        controller.close();
      },
    });

    return new NextResponse(readableStream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      },
    });
  } catch (error) {
    console.error("[Chat] Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
