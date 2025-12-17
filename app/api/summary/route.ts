import { OpenAI } from "openai";
import { NextRequest, NextResponse } from "next/server";
import { getModelConfig } from "@/lib/processing";
import { detectLanguage } from "@/lib/language";

const DEFAULT_MODEL = "phi3.5:latest";

export async function POST(request: NextRequest) {
  try {
    const { context } = await request.json();
    
    const apiKey = process.env.OPENAI_API_KEY || "local";
    const baseURL =
      process.env.OPENAI_BASE_URL ||
      process.env.OPENAI_API_BASE ||
      "http://127.0.0.1:11434/v1";

    if (!context) {
      return NextResponse.json({ summary: "No content to summarize." });
    }

    const openai = new OpenAI({ apiKey, baseURL });
    const model =
      process.env.OPENAI_MODEL ||
      process.env.OPENAI_SUMMARY_MODEL ||
      process.env.QWEN_LARGE_MODEL ||
      DEFAULT_MODEL;

    const modelConfig = getModelConfig(model);
    const lang = detectLanguage(context);
    const isRu = lang === "ru";
    console.log(`[Summary] Using model: ${model} (${modelConfig.modelSize}b), language: ${lang}`);

    const response = await openai.chat.completions.create({
      model: model,
      messages: [
        { 
            role: "system", 
          content: "You are an expert research assistant. Analyze ALL the provided context and provide a comprehensive summary that captures ALL important information.\n\nCRITICAL: Use ALL information from the context. Do not skip or omit details. Extract and summarize everything that is relevant.\n\nStructure:\n1. A brief 1-2 sentence overview covering the main topic.\n2. 5-10 key bullet points highlighting ALL important facts, insights, sections, and details from the context.\n3. A concluding sentence.\n\nKeep it professional, comprehensive, and easy to read. Include all relevant information from the sources.\n\nLanguage: Respond in " + (isRu ? "Russian" : "English") + "." 
        },
        { role: "user", content: `Context:\n${context}` }
      ],
      max_tokens: modelConfig.maxTokensOrganization, // Use organization tokens for summary
      temperature: 0.5,
    });

    const summary = response.choices[0]?.message?.content;
    
    if (!summary) {
      console.error("[Summary] Empty response from OpenAI");
      throw new Error("OpenAI returned empty summary content");
    }
    
    return NextResponse.json({ summary });
  } catch (error) {
    console.error("[Summary] Error:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";
    
    // Provide helpful error messages for common issues
    let userMessage = errorMessage;
    if (errorMessage.includes("ECONNREFUSED") || errorMessage.includes("connect")) {
      userMessage = "Connection error. Make sure Ollama is running: `ollama serve`";
    } else if (errorMessage.includes("model") || errorMessage.includes("not found")) {
      userMessage = `Model not found. Make sure you've pulled the model: \`ollama pull ${DEFAULT_MODEL}\``;
    }
    
    return NextResponse.json({ error: userMessage }, { status: 500 });
  }
}
