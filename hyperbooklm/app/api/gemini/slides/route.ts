import { NextRequest, NextResponse } from "next/server";
import { OpenAI } from "openai";
import { Source } from "@/lib/types";
import { processSourcesWithChunking } from "@/lib/chunking";
import { retryWithBackoff, processChunksInParallel, buildQwenPrompt, getModelConfig } from "@/lib/processing";
import { detectLanguageFromSources } from "@/lib/language";

const DEFAULT_MODEL = "phi3.5:latest";
const TEMPERATURE_EXTRACTION = 0.2;
const TEMPERATURE_ORGANIZATION = 0.3;
const TEMPERATURE_REFINEMENT = 0.1;

/**
 * Stage 1: Extract key points from all chunks in parallel
 */
async function extractKeyPointsFromChunks(
  chunks: any[],
  openai: OpenAI,
  model: string,
  config: { maxTokensExtraction: number; concurrency: number },
  language: "en" | "ru"
): Promise<string[]> {
  const pointArrays = await processChunksInParallel(
    chunks,
    async (chunk, index) => {
      return await retryWithBackoff(async () => {
        console.log(`[Stage 1/3] Processing chunk ${index + 1}/${chunks.length} (${chunk.content.length} chars)...`);
        
        const response = await openai.chat.completions.create({
          model,
          max_tokens: config.maxTokensExtraction,
          temperature: TEMPERATURE_EXTRACTION,
          messages: [
            {
              role: "system",
              content: `You are extracting key points ONLY from the provided text. Do NOT add external knowledge or general information.

Extract ALL key points, facts, and important information that are explicitly mentioned in the text.

Return a JSON array: ["Point 1", "Point 2", ...]

CRITICAL:
- Only extract information that is actually present in the provided text
- Do NOT invent or add general knowledge
- EACH POINT MUST BE A DIRECT QUOTE copied from the text (no paraphrasing, no extra words)
- Do NOT introduce concepts, entities, or terms that are not present in the text

Language of points: ${language === "ru" ? "Russian" : "English"}.`,
            },
            {
              role: "user",
              content: buildQwenPrompt(
                `Extract key points from chunk ${chunk.index + 1}/${chunk.totalChunks} of "${chunk.sourceTitle}".\n\nIMPORTANT: Extract ONLY information from this specific text. Do NOT add external information:`,
                chunk.content,
                'json'
              ),
            },
          ],
        });

        const content = response.choices?.[0]?.message?.content || "[]";
        console.log(`[Stage 1/3] Chunk ${index + 1} raw response (first 200 chars): ${content.substring(0, 200)}...`);
        
        let cleaned = content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
        
        try {
          const points = JSON.parse(cleaned);
          const result = Array.isArray(points) ? points : [];
          console.log(`[Stage 1/3] Chunk ${index + 1} extracted ${result.length} points`);
          return result;
        } catch (parseError) {
          // Second attempt: try to extract the first JSON array in the output
          const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
          if (arrayMatch) {
            try {
              const points = JSON.parse(arrayMatch[0]);
              const result = Array.isArray(points) ? points : [];
              console.log(`[Stage 1/3] Chunk ${index + 1} extracted ${result.length} points from inner array`);
              return result;
            } catch (innerError) {
              console.error(`[Stage 1/3] Inner array JSON parse error for chunk ${index + 1}:`, innerError);
            }
          }

          console.error(`[Stage 1/3] JSON parse error for chunk ${index + 1}:`, parseError);
          console.error(`[Stage 1/3] Failed content: ${cleaned.substring(0, 500)}`);
          // Fallback: ignore this chunk, let other chunks provide points
          return [];
        }
      });
    },
    config.concurrency
  );

  const flat = pointArrays.flat();
  console.log(`[Stage 1/3] Total points from all chunks: ${flat.length}`);
  return flat;
}

/**
 * Stage 2: Organize points into slide topics
 */
async function organizeIntoSlideTopics(
  points: string[],
  openai: OpenAI,
  model: string,
  maxTokens: number,
  language: "en" | "ru"
): Promise<any[]> {
  return await retryWithBackoff(async () => {
    const response = await openai.chat.completions.create({
      model,
      max_tokens: maxTokens,
      temperature: TEMPERATURE_ORGANIZATION,
      messages: [
        {
          role: "system",
          content: `Organize the provided points into slide topics. Each topic should have 3-5 related points.

Return ONLY valid JSON:
{
  "slides": [
    {
      "topic": "Slide Topic",
      "points": ["Point 1", "Point 2", "Point 3"]
    }
  ]
}

CRITICAL RULES:
- Use ONLY the points provided below
- Do NOT add external information or general knowledge
- Create as many slides as needed to cover ALL points (3-15 slides typically)
- Group related points together logically
- Each slide should have 2-5 points
- Include ALL provided points
- Do NOT invent new points
- Language of topics and points: ${language === "ru" ? "Russian" : "English"}.
- Return ONLY the JSON object`,
        },
        {
          role: "user",
          content: buildQwenPrompt(
            `Organize ONLY these ${points.length} points into slide topics. Do NOT add external information:`,
            points.join("\n• "),
            'json'
          ),
        },
      ],
    });

    const content = response.choices?.[0]?.message?.content || "{}";
    const cleaned = content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
    const data = JSON.parse(cleaned);
    return data.slides || [];
  });
}

/**
 * Stage 3: Create final professional slides with formatting
 */
async function createFinalSlides(
  slideTopics: any[],
  openai: OpenAI,
  model: string,
  maxTokens: number,
  language: "en" | "ru"
): Promise<any[]> {
  return await retryWithBackoff(async () => {
    const response = await openai.chat.completions.create({
      model,
      max_tokens: maxTokens,
      temperature: TEMPERATURE_REFINEMENT,
      messages: [
        {
          role: "system",
          content: `Create professional presentation slides ONLY from the provided topics and points. Do NOT add external knowledge.

Return ONLY valid JSON:
{
  "slides": [
    {
      "title": "Slide Title",
      "bullets": ["Bullet 1", "Bullet 2", "Bullet 3"]
    }
  ]
}

CRITICAL RULES:
- Create one slide per topic provided
- Use ONLY the information from the provided topics and points
- Do NOT add external information, examples, or general knowledge
- Titles should be clear and based on the topic
- Bullets should be concise versions of the provided points (10-15 words max)
- Use professional presentation language
- Include ALL topics provided
- Language of slide titles and bullets: ${language === "ru" ? "Russian" : "English"}.
- Return ONLY the JSON object`,
        },
        {
          role: "user",
          content: buildQwenPrompt(
            `Create final professional slides from these ${slideTopics.length} topics.\n\nIMPORTANT: Use ONLY the information provided. Do NOT add external knowledge:`,
            JSON.stringify(slideTopics, null, 2),
            'json'
          ),
        },
      ],
    });

    const content = response.choices?.[0]?.message?.content || "{}";
    const cleaned = content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
    const data = JSON.parse(cleaned);
    return data.slides || [];
  });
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

    const language = detectLanguageFromSources(sources);

    console.log(`\n========================================`);
    console.log(`[Slides] Multi-Stage Processing Started`);
    console.log(`[Slides] Model: ${model}`);
    console.log(`[Slides] Sources: ${sources.length}`);
    console.log(`[Slides] Detected language: ${language}`);
    console.log(`========================================\n`);

    // Log source content info
    const totalTextLength = sources.reduce((sum, s) => {
      const text = s.text || s.content || "";
      return sum + text.trim().length;
    }, 0);
    
    console.log(`[Slides] Total source text length: ${totalTextLength} chars`);
    
    if (totalTextLength < 100) {
      console.error(`[Slides] ERROR: Almost no text content (${totalTextLength} chars)`);
      throw new Error(
        `Insufficient text content for slide generation (${totalTextLength} chars).\n\n` +
        `Your document contains almost no text. Please use a document with actual content.`
      );
    }
    
    if (totalTextLength < 500) {
      console.warn(`[Slides] Warning: Short document (${totalTextLength} chars). Results may be limited.`);
    }

    // STAGE 1: Chunking and Key Points Extraction
    console.log(`[Stage 1/3] Extracting key points from all chunks...`);
    const modelConfig = getModelConfig(model);
    console.log(`[Slides] Model config: ${modelConfig.modelSize}b model, chunk size: ${modelConfig.chunkSize}, concurrency: ${modelConfig.concurrency}`);
    const chunks = processSourcesWithChunking(sources, modelConfig.chunkSize);
    console.log(`[Stage 1/3] Created ${chunks.length} semantic chunks`);
    
    const allPoints = await extractKeyPointsFromChunks(chunks, openai, model, modelConfig, language);
    console.log(`[Stage 1/3] ✓ Extracted ${allPoints.length} key points`);
    console.log(`[Stage 1/3] Time elapsed: ${((Date.now() - startTime) / 1000).toFixed(1)}s\n`);

    if (allPoints.length === 0) {
      console.error("[Slides] ERROR: No key points extracted from sources");
      console.error("[Slides] Debug info:");
      console.error(`  - Chunks created: ${chunks.length}`);
      console.error(`  - Model: ${model} (${modelConfig.modelSize}b)`);
      console.error(`  - Max tokens: ${modelConfig.maxTokensExtraction}`);
      console.error(`  - Concurrency: ${modelConfig.concurrency}`);
      console.error(`  - First chunk length: ${chunks[0]?.content?.length || 0} chars`);
      throw new Error("No key points extracted from sources. Check console logs for details.");
    }

    // STAGE 2: Organization into Slide Topics
    console.log(`[Stage 2/3] Organizing into slide topics...`);
    const slideTopics = await organizeIntoSlideTopics(allPoints, openai, model, modelConfig.maxTokensOrganization, language);
    console.log(`[Stage 2/3] ✓ Created ${slideTopics.length} slide topics`);
    console.log(`[Stage 2/3] Time elapsed: ${((Date.now() - startTime) / 1000).toFixed(1)}s\n`);

    // STAGE 3: Final Slide Creation
    console.log(`[Stage 3/3] Creating final professional slides...`);
    const finalSlides = await createFinalSlides(slideTopics, openai, model, modelConfig.maxTokensRefinement, language);
    console.log(`[Stage 3/3] ✓ Generated ${finalSlides.length} final slides`);
    console.log(`[Stage 3/3] Time elapsed: ${((Date.now() - startTime) / 1000).toFixed(1)}s\n`);

    const totalTime = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`========================================`);
    console.log(`[Slides] Processing Complete!`);
    console.log(`[Slides] Total Time: ${totalTime}s`);
    console.log(`========================================\n`);

    return NextResponse.json({
      notebookId,
      generatedAt: Date.now(),
      slides: finalSlides,
      meta: {
        processingTimeSeconds: parseFloat(totalTime),
        stages: 3,
        chunksProcessed: chunks.length,
        pointsExtracted: allPoints.length,
        slidesGenerated: finalSlides.length,
        model: model,
      },
    });
  } catch (error) {
    console.error("\n[Slides] ERROR:", error);
    const errorMessage = error instanceof Error ? error.message : "Unknown error";

    let userMessage = errorMessage;
    if (errorMessage.includes("ECONNREFUSED") || errorMessage.includes("connect")) {
      userMessage = "Connection error. Make sure Ollama is running: `ollama serve`";
    } else if (errorMessage.includes("model") || errorMessage.includes("not found")) {
      userMessage = `Model not found. Make sure you've pulled the model: \`ollama pull ${DEFAULT_MODEL}\``;
    }

    return NextResponse.json({ error: userMessage }, { status: 500 });
  }
}
