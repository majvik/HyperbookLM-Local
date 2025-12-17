import { NextRequest, NextResponse } from "next/server";
import { OpenAI } from "openai";
import { exec } from "child_process";
import { promisify } from "util";
import { writeFile, unlink, readFile } from "fs/promises";
import { join } from "path";
import { tmpdir } from "os";
import { detectLanguageFromSources } from "@/lib/language";

const execAsync = promisify(exec);
const DEFAULT_MODEL = "phi3.5:latest";

export async function POST(request: NextRequest) {
  try {
    const { text, sources, language = "en" } = await request.json();

    if (!text && !sources) {
      return NextResponse.json(
        { error: "Text or sources are required" },
        { status: 400 }
      );
    }

    const apiKey = process.env.OPENAI_API_KEY || "local";
    const baseURL =
      process.env.OPENAI_BASE_URL ||
      process.env.OPENAI_API_BASE ||
      "http://127.0.0.1:11434/v1";

    const openai = new OpenAI({ apiKey, baseURL });

    const model =
      process.env.OPENAI_MODEL ||
      process.env.OPENAI_SUMMARY_MODEL ||
      process.env.QWEN_LARGE_MODEL ||
      DEFAULT_MODEL;

    // If sources provided, generate audio script from them
    let textToSpeak = text;
    if (sources && sources.length > 0) {
      // Limit source content to ~2000 chars per source to keep input manageable
      // Target: 2-3 minutes audio = ~300-500 words = ~2000-3500 characters
      const sourceContent = sources
        .filter((s: any) => s.status === "success" && (s.text || s.content))
        .slice(0, 5) // Limit to first 5 sources
        .map((s: any, idx: number) => {
          const content = (s.text || s.content || "").slice(0, 2000); // Reduced from 8000
          return `[Source ${idx + 1}] ${s.title ?? s.url}\n${content}`;
        })
        .join("\n\n");

      // Determine language from sources if not explicitly provided
      let detectedLanguage = language;
      if (language === "en" && sources && sources.length > 0) {
        detectedLanguage = detectLanguageFromSources(sources);
        console.log(`[Audio] Auto-detected language: ${detectedLanguage}`);
      }

      const languageInstruction = detectedLanguage === "ru" 
        ? "Write the script in Russian (Русский язык)."
        : "Write the script in English.";

      const response = await openai.chat.completions.create({
        model: model,
        messages: [
          {
            role: "system",
            content: `You are a professional podcast script writer. Create a concise audio script for 2-3 minutes of narration (approximately 300-500 words, 2000-3500 characters). Focus on the most important points. Write in a natural, conversational style suitable for narration. Be concise and engaging. Do NOT exceed 3500 characters in your response. ${languageInstruction}`,
          },
          {
            role: "user",
            content: `Create a short 2-3 minute audio script (max 3500 characters) summarizing the key points from these sources. ${languageInstruction}\n\n${sourceContent}`,
          },
        ],
        max_tokens: 800, // Reduced to ensure shorter script (800 tokens ≈ 2000-3000 chars)
        temperature: 0.7,
    });

      textToSpeak = response.choices?.[0]?.message?.content || text || "No content available.";
      
      // Additional safety: truncate if somehow too long
      if (textToSpeak.length > 3500) {
        textToSpeak = textToSpeak.slice(0, 3500) + "...";
      }
    } else if (text) {
      // If text provided directly, limit it to reasonable length for 2-3 min audio
      textToSpeak = text.slice(0, 3500);
    }

    if (!textToSpeak) {
      // As a fallback, try to build text from sources directly
      if (sources && sources.length > 0) {
        const combined = sources
          .filter((s: any) => s.status === "success" && (s.text || s.content))
          .map((s: any) => s.text || s.content || "")
          .join("\n\n");

        textToSpeak = combined.slice(0, 3500);
      }

      if (!textToSpeak) {
        return NextResponse.json(
          { error: "No text content to generate audio from" },
          { status: 400 }
        );
      }
    }

    // Check if Piper TTS is available
    const piperPath = process.env.PIPER_PATH || "piper";
    // Select model based on language
    const piperModel = language === "ru" 
      ? (process.env.PIPER_MODEL_RU || "ru_RU-denis-medium")
      : (process.env.PIPER_MODEL || "en_US-lessac-medium");
    const usePiper = process.env.USE_PIPER_TTS === "true";

    if (usePiper) {
      try {
        // Create temporary files
        const tempDir = tmpdir();
        const inputFile = join(tempDir, `piper-input-${Date.now()}.txt`);
        const outputFile = join(tempDir, `piper-output-${Date.now()}.wav`);

        // Write text to file
        await writeFile(inputFile, textToSpeak, "utf-8");

        // Run piper TTS
        // Format: piper --model <model> --input_file <input> --output_file <output>
        const modelPath = process.env.PIPER_MODEL_PATH 
          ? `${process.env.PIPER_MODEL_PATH}/${piperModel}.onnx`
          : piperModel;

        const command = `${piperPath} --model "${modelPath}" --input_file "${inputFile}" --output_file "${outputFile}"`;

        await execAsync(command);

        // Read the generated audio file
        const audioBuffer = await readFile(outputFile);

        // Clean up temporary files
        await unlink(inputFile).catch(() => {});
        await unlink(outputFile).catch(() => {});
    
        // Return audio file
    return new NextResponse(audioBuffer, {
      headers: {
            "Content-Type": "audio/wav",
            "Content-Length": audioBuffer.length.toString(),
      },
        });
      } catch (piperError) {
        console.error("[Audio] Piper TTS error:", piperError);
        // Fallback to returning script for Web Speech API
        console.log("[Audio] Falling back to Web Speech API");
      }
    }

    // Determine final language (may have been auto-detected)
    let finalLanguage = language;
    if (sources && sources.length > 0 && language === "en") {
      finalLanguage = detectLanguageFromSources(sources);
    }

    // Fallback: Return the text script - client will use Web Speech API for TTS
    return NextResponse.json({
      script: textToSpeak,
      text: textToSpeak,
      language: finalLanguage,
    });
  } catch (error) {
    console.error("[Audio] Error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unknown error" },
      { status: 500 }
    );
  }
}
