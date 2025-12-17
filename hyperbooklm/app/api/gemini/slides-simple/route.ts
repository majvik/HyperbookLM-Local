import { NextRequest, NextResponse } from "next/server";
import { OpenAI } from "openai";
import { Source } from "@/lib/types";

const DEFAULT_MODEL = "phi3.5:latest";
const MAX_CONTEXT_CHARS = 6000; // Ограничение для мини-модели
const LLM_TIMEOUT_MS = 300000; // 5 минут максимум
const JSON_REPAIR_TEMPERATURE = 0;

function buildContentFromSources(sources: Source[], maxChars = MAX_CONTEXT_CHARS) {
  const payload = sources
    .filter((s) => s.status === "success" && (s.text || s.content))
    .map((s, idx) => {
      const text = (s.text || s.content || "").slice(0, maxChars);
      return `[Source ${idx + 1}] Title: ${s.title ?? s.url}\nContent:\n${text}`;
    })
    .join("\n\n---\n\n");
  if (!payload) {
    throw new Error("No source text available for generation.");
  }
  return payload;
}

async function repairJsonResponse(
  openai: OpenAI,
  model: string,
  rawResponse: string,
  schema: string
): Promise<any> {
  console.log("[Slides] Attempting JSON repair...");
  
  const repairPrompt = `Convert this text into valid JSON. The text may contain explanations or errors. Extract or generate ONLY the JSON object that matches this schema:

${schema}

Raw response to convert:
${rawResponse.substring(0, 2000)}

CRITICAL: Output ONLY valid JSON. Start with { and end with }. No explanations, no markdown, no text outside JSON.`;

  try {
    const repairResponse = await Promise.race([
      openai.chat.completions.create({
        model,
        max_tokens: 3000,
        temperature: JSON_REPAIR_TEMPERATURE,
        messages: [
          {
            role: "system",
            content: "You are a JSON converter. Convert any text into valid JSON. Output ONLY JSON, nothing else.",
          },
          {
            role: "user",
            content: repairPrompt,
          },
        ],
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("JSON repair timeout")), 60000)
      ),
    ]) as any;

    const repairContent = repairResponse.choices?.[0]?.message?.content || "";
    let cleaned = repairContent
      .replace(/```json\s*/gi, "")
      .replace(/```/g, "")
      .replace(/<json>([\s\S]*?)<\/json>/gi, "$1")
      .trim();

    // Try to extract JSON
    const jsonMatch = cleaned.match(/(\{[\s\S]*\})/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[1]);
    }
    return JSON.parse(cleaned);
  } catch (error) {
    console.error("[Slides] JSON repair failed:", error);
    throw error;
  }
}

function validateSlides(slides: any[]): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  if (!Array.isArray(slides) || slides.length === 0) {
    errors.push("Slides must be a non-empty array");
    return { valid: false, errors };
  }

  slides.forEach((slide, idx) => {
    if (!slide.title || typeof slide.title !== "string") {
      errors.push(`Slide ${idx + 1}: missing or invalid title`);
    }
    if (!Array.isArray(slide.bullets) || slide.bullets.length < 3) {
      errors.push(`Slide ${idx + 1}: must have at least 3 bullets`);
    }
  });

  return { valid: errors.length === 0, errors };
}

export async function POST(request: NextRequest) {
  const startTime = Date.now();
  
  try {
    const { notebookId, sources } = await request.json();

    const apiKey = process.env.OPENAI_API_KEY || "local";
    const baseURL =
      process.env.OPENAI_BASE_URL ||
      process.env.OPENAI_API_BASE ||
      "http://127.0.0.1:11434/v1";

    const openai = new OpenAI({ apiKey, baseURL });

    const model =
      process.env.OPENAI_MODEL ||
      process.env.QWEN_LARGE_MODEL ||
      DEFAULT_MODEL;

    console.log(`\n[Slides] Simple single-stage processing`);
    console.log(`[Slides] Model: ${model}`);
    console.log(`[Slides] Provider: ${baseURL}`);
    console.log(`[Slides] Sources: ${sources.length}`);

    const sourceContent = buildContentFromSources(sources, MAX_CONTEXT_CHARS);
    console.log(`[Slides] Content length: ${sourceContent.length} chars`);

    const systemPrompt = `You are a presentation slides generator. You MUST output ONLY valid JSON.

CRITICAL REQUIREMENTS:
1. Output MUST start with { and end with }
2. Output MUST have a "slides" key with an array of slide objects
3. Each slide MUST have "title" (string) and "bullets" (array of strings, minimum 3 items)
4. Create 8-15 slides covering all important topics from the provided content
5. NO explanations, NO markdown, NO text outside JSON
6. If you output ANY character outside JSON, it is an ERROR

Example format:
{"slides":[{"title":"Introduction","bullets":["Point 1","Point 2","Point 3"]},{"title":"Main Topic","bullets":["Detail A","Detail B","Detail C"]}]}

RULES:
- Start with {"slides":
- End with }
- NO other text before or after
- Use ONLY information from the provided content
- Do NOT invent or add external knowledge`;

    const userPrompt = `Create presentation slides from this content. Output ONLY valid JSON with "slides" array:\n\n${sourceContent}`;

    // Log final payload for debugging
    console.log(`[Slides] Final payload to model:`);
    console.log(`  - Model: ${model}`);
    console.log(`  - Temperature: 0`);
    console.log(`  - Max tokens: 4000`);
    console.log(`  - System prompt (first 500 chars): ${systemPrompt.substring(0, 500)}`);
    console.log(`  - User prompt (first 500 chars): ${userPrompt.substring(0, 500)}`);

    const requestPayload = {
      model,
      max_tokens: 4000,
      temperature: 0, // Жёстко 0 для структурных задач
      messages: [
        {
          role: "system" as const,
          content: systemPrompt,
        },
        {
          role: "user" as const,
          content: userPrompt,
        },
      ],
    };

    const response = await Promise.race([
      openai.chat.completions.create(requestPayload as any),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("LLM request timeout")), LLM_TIMEOUT_MS)
      ),
    ]) as any;

    const content = response.choices?.[0]?.message?.content || "{}";
    console.log("[Slides] Raw model response (first 500 chars):", content.substring(0, 500));
    
    let cleaned = content
      .replace(/```json\s*/gi, "")
      .replace(/```/g, "")
      .replace(/<json>([\s\S]*?)<\/json>/gi, "$1")
      .trim();

    let data;
    let needsRepair = false;
    
    try {
      // Try direct parse first
      data = JSON.parse(cleaned);
      console.log("[Slides] Parsed successfully. Keys:", Object.keys(data));
      console.log("[Slides] Data.slides:", Array.isArray(data.slides) ? `Array[${data.slides.length}]` : typeof data.slides);
    } catch (e) {
      console.error("[Slides] Parse error (first attempt):", e);
      needsRepair = true;

      // Try to extract the first JSON object from the text
      const match = cleaned.match(/(\{[\s\S]*\})/);
      if (match) {
        try {
          data = JSON.parse(match[1]);
          console.log("[Slides] Extracted JSON from text");
        } catch (e2) {
          console.error("[Slides] Parse error (extracted JSON):", e2);
          needsRepair = true;
        }
      } else {
        console.error("[Slides] No JSON object found in response");
        needsRepair = true;
      }
    }

    // JSON Repair fallback
    if (needsRepair && !data) {
      try {
        const schema = `{"slides": [{"title": "string", "bullets": ["string", "string", "string"]}]}`;
        data = await repairJsonResponse(openai, model, content, schema);
        console.log("[Slides] JSON repair successful");
      } catch (repairError) {
        console.error("[Slides] JSON repair failed, using fallback generation");
        // Fallback: build simple slides directly from source content
        const fallbackText = sourceContent;
        const sentences = fallbackText
          .split(/[\.\!\?]\s+/)
          .map(s => s.trim())
          .filter(s => s.length > 20)
          .slice(0, 36); // До 12 слайдов по 3 предложения

        const fallbackSlides: { title: string; bullets: string[] }[] = [];
        const chunkSize = 3;

        for (let i = 0; i < sentences.length && fallbackSlides.length < 12; i += chunkSize) {
          const chunk = sentences.slice(i, i + chunkSize);
          if (chunk.length === 0) continue;
          const titleSentence = chunk[0];
          const title =
            titleSentence.length > 80
              ? titleSentence.slice(0, 77) + "..."
              : titleSentence;
          const bullets = chunk.map((s) =>
            s.length > 120 ? s.slice(0, 117) + "..." : s
          );
          if (bullets.length >= 3) {
            fallbackSlides.push({ title, bullets });
          }
        }

        data = {
          slides:
            fallbackSlides.length > 0
              ? fallbackSlides
              : [
                  {
                    title: sources[0]?.title || "Document Overview",
                    bullets: [
                      "Content extracted from document",
                      "Key information summarized",
                      "Presentation ready for review",
                    ],
                  },
                ],
        };
      }
    }

    const slides = data?.slides || [];
    
    // Validation
    const validation = validateSlides(slides);
    if (!validation.valid) {
      console.warn("[Slides] Validation failed:", validation.errors);
      
      // Try one retry with enhanced prompt if validation fails
      if (slides.length === 0 || slides.some((s: any) => !s.bullets || s.bullets.length < 3)) {
        console.log("[Slides] Attempting retry with enhanced prompt...");
        try {
          const retryResponse = await Promise.race([
            openai.chat.completions.create({
              model,
              max_tokens: 4000,
              temperature: 0,
              messages: [
                {
                  role: "system" as const,
                  content: systemPrompt + "\n\nCRITICAL: Each slide MUST have at least 3 bullets. This is mandatory.",
                },
                {
                  role: "user" as const,
                  content: userPrompt + "\n\nIMPORTANT: Ensure every slide has at least 3 bullet points.",
                },
              ],
            }),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error("Retry timeout")), LLM_TIMEOUT_MS)
            ),
          ]) as any;

          const retryContent = retryResponse.choices?.[0]?.message?.content || "";
          let retryCleaned = retryContent
            .replace(/```json\s*/gi, "")
            .replace(/```/g, "")
            .replace(/<json>([\s\S]*?)<\/json>/gi, "$1")
            .trim();

          const retryMatch = retryCleaned.match(/(\{[\s\S]*\})/);
          if (retryMatch) {
            try {
              const retryData = JSON.parse(retryMatch[1]);
              if (retryData.slides && Array.isArray(retryData.slides) && retryData.slides.length > 0) {
                const retryValidation = validateSlides(retryData.slides);
                if (retryValidation.valid) {
                  console.log("[Slides] Retry successful with valid slides");
                  data = retryData;
                }
              }
            } catch (e) {
              console.error("[Slides] Retry parse failed:", e);
            }
          }
        } catch (retryError) {
          console.error("[Slides] Retry failed:", retryError);
        }
      }
    }

    const finalSlides = data?.slides || [];
    
    if (finalSlides.length === 0) {
      console.warn("[Slides] WARNING: slides array is empty after all attempts!");
    }

    const totalTime = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`[Slides] Complete: ${finalSlides.length} slides in ${totalTime}s\n`);

    return NextResponse.json({
      notebookId,
      generatedAt: Date.now(),
      slides: finalSlides,
      meta: {
        processingTimeSeconds: parseFloat(totalTime),
        slidesGenerated: finalSlides.length,
        model: model,
      },
    });
  } catch (error) {
    console.error("[Slides] ERROR:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";

    let userMessage = errorMessage;
    if (errorMessage.includes("timeout")) {
      userMessage = "Request timed out. The model took too long to respond.";
    } else if (errorMessage.includes("ECONNREFUSED") || errorMessage.includes("connect")) {
      userMessage = "Connection error. Make sure Ollama is running: `ollama serve`";
    } else if (errorMessage.includes("model") || errorMessage.includes("not found")) {
      userMessage = `Model not found. Make sure you've pulled the model: \`ollama pull ${DEFAULT_MODEL}\``;
    }

    return NextResponse.json({ error: userMessage }, { status: 500 });
  }
}
