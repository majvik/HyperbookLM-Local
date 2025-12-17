import { NextRequest, NextResponse } from "next/server";
import { Source } from "@/lib/types";
import { processSourcesWithChunking } from "@/lib/chunking";
import { retryWithBackoff, processChunksInParallel, buildQwenPrompt, getModelConfig } from "@/lib/processing";
import { detectLanguageFromSources } from "@/lib/language";

const DEFAULT_MODEL = "phi3.5:latest";
const MAX_TOKENS = 8000;
const TEMPERATURE_EXTRACTION = 0.2; // Low for factual extraction
const TEMPERATURE_ORGANIZATION = 0.3; // Medium-low for structuring
const TEMPERATURE_REFINEMENT = 0.1; // Very low for final refinement

interface MindmapNode {
  title: string;
  children?: MindmapNode[];
}

/**
 * Stage 1: Extract topics from all chunks in parallel
 */
async function extractTopicsParallel(
  chunks: any[],
  model: string,
  baseURL: string,
  apiKey: string,
  config: { maxTokensExtraction: number; concurrency: number },
  language: "en" | "ru"
): Promise<string[]> {
  const topicArrays = await processChunksInParallel(
    chunks,
    async (chunk, index) => {
      return await retryWithBackoff(async () => {
        console.log(`[Stage 1/4] Processing chunk ${index + 1}/${chunks.length} (${chunk.content.length} chars)...`);
        
        const response = await fetch(`${baseURL}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            max_tokens: config.maxTokensExtraction,
            temperature: TEMPERATURE_EXTRACTION,
            messages: [
              {
                role: "system",
                content: `You are a content analyzer specializing in topic extraction. Extract ALL topics, sections, headers, key concepts, and themes that are explicitly mentioned in the provided text.

Return a JSON array of topics: ["Topic 1", "Topic 2", "Topic 3", ...]

CRITICAL RULES:
- Extract ONLY topics that are actually present in the text
- Do NOT add external knowledge or general topics
- Include main topics AND subtopics from the text
- Extract section names, headers, key concepts mentioned
- Be exhaustive but accurate - extract EVERYTHING that's in the text
- Language of topics: ${language === "ru" ? "Russian" : "English"}.
- Return ONLY the JSON array, no markdown, no explanations`,
              },
              {
                role: "user",
                content: buildQwenPrompt(
                  `Extract all topics from this content chunk (${chunk.index + 1}/${chunk.totalChunks} from source "${chunk.sourceTitle}").\n\nIMPORTANT: Extract ONLY topics explicitly mentioned in this text. Do NOT add external information:`,
                  chunk.content,
                  'json'
                ),
              },
            ],
          }),
        });

        if (!response.ok) throw new Error(`API error: ${response.status}`);

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content || "[]";
        console.log(`[Stage 1/4] Chunk ${index + 1} raw response (first 200 chars): ${content.substring(0, 200)}...`);
        
        let cleaned = content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
        
        try {
          const topics = JSON.parse(cleaned);
          const result = Array.isArray(topics) ? topics : [];
          console.log(`[Stage 1/4] Chunk ${index + 1} extracted ${result.length} topics`);
          return result;
        } catch (parseError) {
          // Second attempt: try to extract the first JSON array in the output
          const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
          if (arrayMatch) {
            try {
              const topics = JSON.parse(arrayMatch[0]);
              const result = Array.isArray(topics) ? topics : [];
              console.log(`[Stage 1/4] Chunk ${index + 1} extracted ${result.length} topics from inner array`);
              return result;
            } catch (innerError) {
              console.error(`[Stage 1/4] Inner array JSON parse error for chunk ${index + 1}:`, innerError);
            }
          }

          console.error(`[Stage 1/4] JSON parse error for chunk ${index + 1}:`, parseError);
          console.error(`[Stage 1/4] Failed content: ${cleaned.substring(0, 500)}`);
          // Fallback: ignore this chunk, let other chunks provide topics
          return [];
        }
      });
    },
    config.concurrency
  );

  // Flatten and deduplicate
  const allTopics = topicArrays.flat();
  const uniqueTopics = [...new Set(allTopics)];
  console.log(`[Stage 1/4] Total topics from all chunks: ${allTopics.length} (${uniqueTopics.length} unique)`);
  return uniqueTopics;
}

/**
 * Stage 2: Group topics into hierarchical categories
 */
async function createTopicHierarchy(
  topics: string[],
  model: string,
  baseURL: string,
  apiKey: string,
  maxTokens: number,
  language: "en" | "ru"
): Promise<any> {
  return await retryWithBackoff(async () => {
    const response = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature: TEMPERATURE_ORGANIZATION,
        messages: [
          {
            role: "system",
            content: `You are a taxonomy expert. Organize the provided topics into a logical hierarchical structure with categories and subcategories.

Return ONLY valid JSON:
{
  "categories": [
    {
      "name": "Main Category",
      "subcategories": [
        {
          "name": "Subcategory",
          "topics": ["Topic 1", "Topic 2"]
        }
      ]
    }
  ]
}

Rules:
- Create 5-15 main categories
- Each category can have multiple subcategories
- Group related topics together logically
- Include ALL topics provided
- Language of category and subcategory names: ${language === "ru" ? "Russian" : "English"}.
- Return ONLY the JSON object`,
          },
          {
            role: "user",
            content: buildQwenPrompt(
              `Organize these ${topics.length} topics into a hierarchical structure:`,
              topics.join("\n• "),
              'json'
            ),
          },
        ],
      }),
    });

    if (!response.ok) throw new Error(`API error: ${response.status}`);

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "{}";
    const cleaned = content.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
    return JSON.parse(cleaned);
  });
}

/**
 * Stage 3: Enrich each category with details from source content
 */
async function enrichCategoriesWithDetails(
  categories: any[],
  sourceContent: string,
  model: string,
  baseURL: string,
  apiKey: string,
  maxTokens: number,
  language: "en" | "ru"
): Promise<MindmapNode[]> {
  return await processChunksInParallel(
    categories,
    async (category) => {
      return await retryWithBackoff(async () => {
        const subcategories = category.subcategories || [];
        const topicsText = subcategories
          .map((sub: any) => `${sub.name}: ${sub.topics.join(", ")}`)
          .join("\n");

        const response = await fetch(`${baseURL}/chat/completions`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            max_tokens: maxTokens,
            temperature: TEMPERATURE_ORGANIZATION,
            messages: [
              {
                role: "system",
                content: `You create detailed mindmap nodes. Build a comprehensive hierarchical structure for the given category using information from the source content.

Return ONLY valid JSON:
{
  "title": "Category Name",
  "children": [
    {
      "title": "Subcategory or Topic",
      "children": [
        {"title": "Detail or Point"},
        {"title": "Another Detail"}
      ]
    }
  ]
}

Rules:
- Create up to 5 levels of hierarchy
- Include specific details, facts, and points from the source
- Be comprehensive - don't skip information
- Each node must have a "title" property
- Children are optional
- Language of all titles: ${language === "ru" ? "Russian" : "English"}.
- Return ONLY the JSON object`,
              },
              {
                role: "user",
                content: buildQwenPrompt(
                  `Create a detailed mindmap structure for category "${category.name}" with these topics:\n${topicsText}\n\nFind relevant details in the source content below:`,
                  sourceContent.slice(0, 20000),
                  'json'
                ),
              },
            ],
          }),
        });

        if (!response.ok) throw new Error(`API error: ${response.status}`);

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content || "{}";
        console.log(`[Stage 3/4] Category "${category.name}" raw response (first 300 chars): ${content.substring(0, 300)}`);
        
        let cleaned = content
          .replace(/```json\s*/gi, "")
          .replace(/```\s*/g, "")
          .replace(/,(\s*[}\]])/g, "$1")
          .trim();
        
        // Try to extract JSON if there's text before/after
        const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          cleaned = jsonMatch[0];
        }
        
        try {
          const parsed = JSON.parse(cleaned);
          console.log(`[Stage 3/4] Category "${category.name}" parsed successfully`);
          return parsed;
        } catch (parseError) {
          console.error(`[Stage 3/4] JSON parse error for category "${category.name}":`, parseError);
          console.error(`[Stage 3/4] Cleaned content: ${cleaned.substring(0, 500)}`);
          
          // Return a fallback structure
          return {
            title: category.name,
            children: (category.subcategories || []).map((sub: any) => ({
              title: sub.name,
              children: (sub.topics || []).map((topic: string) => ({ title: topic }))
            }))
          };
        }
      });
    },
    1 // Process 1 category at a time (sequential for stability)
  );
}

/**
 * Stage 4: Create final unified mindmap
 */
async function createFinalMindmap(
  enrichedNodes: MindmapNode[],
  mainTitle: string,
  model: string,
  baseURL: string,
  apiKey: string,
  maxTokens: number,
  language: "en" | "ru"
): Promise<MindmapNode> {
  return await retryWithBackoff(async () => {
    const response = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature: TEMPERATURE_REFINEMENT,
        messages: [
          {
            role: "system",
            content: `You finalize and organize a comprehensive mindmap. Merge the provided category nodes into a single coherent mindmap structure.

Return ONLY valid JSON:
{
  "title": "Main Document Title",
  "children": [...]
}

Rules:
- Preserve ALL information from the input nodes
- Organize logically and clearly
- Remove duplicate information but keep unique details
- Maintain hierarchical structure
- Ensure valid JSON (no trailing commas)
- Language of all titles: ${language === "ru" ? "Russian" : "English"}.
- Return ONLY the JSON object`,
          },
          {
            role: "user",
            content: buildQwenPrompt(
              `Create a final unified mindmap titled "${mainTitle}" from these ${enrichedNodes.length} category structures:`,
              JSON.stringify(enrichedNodes, null, 2),
              'json'
            ),
          },
        ],
      }),
    });

    if (!response.ok) throw new Error(`API error: ${response.status}`);

    const data = await response.json();
    const content = data.choices?.[0]?.message?.content || "{}";
    const cleaned = content
      .replace(/```json\s*/gi, "")
      .replace(/```\s*/g, "")
      .replace(/,(\s*[}\]])/g, "$1")
      .trim();
    
    return JSON.parse(cleaned);
  });
}

export async function POST(request: NextRequest) {
  const startTime = Date.now();
  
  try {
    const { notebookId, sources } = await request.json();

    const apiKey = process.env.OPENAI_API_KEY || "local";
    const baseURL = (
      process.env.OPENAI_BASE_URL ||
      process.env.OPENAI_API_BASE ||
      "http://127.0.0.1:11434/v1"
    ).replace(/\/$/, "");

    const model =
      process.env.OPENAI_MODEL ||
      process.env.QWEN_LARGE_MODEL ||
      DEFAULT_MODEL;

    const language = detectLanguageFromSources(sources);

    console.log(`\n========================================`);
    console.log(`[Mindmap] Multi-Stage Processing Started`);
    console.log(`[Mindmap] Model: ${model}`);
    console.log(`[Mindmap] Sources: ${sources.length}`);
    console.log(`[Mindmap] Detected language: ${language}`);
    console.log(`========================================\n`);

    // Log source content info
    const totalTextLength = sources.reduce((sum, s) => {
      const text = s.text || s.content || "";
      return sum + text.trim().length;
    }, 0);
    
    console.log(`[Mindmap] Total source text length: ${totalTextLength} chars`);
    
    if (totalTextLength < 100) {
      console.error(`[Mindmap] ERROR: Almost no text content (${totalTextLength} chars)`);
      throw new Error(
        `Insufficient text content for mindmap generation (${totalTextLength} chars).\n\n` +
        `Your document contains almost no text. Please use a document with actual content.`
      );
    }
    
    if (totalTextLength < 500) {
      console.warn(`[Mindmap] Warning: Short document (${totalTextLength} chars). Results may be limited.`);
    }
    
    // STAGE 1: Chunking and Topic Extraction
    console.log(`[Stage 1/4] Extracting topics from all chunks...`);
    const modelConfig = getModelConfig(model);
    console.log(`[Mindmap] Model config: ${modelConfig.modelSize}b model, chunk size: ${modelConfig.chunkSize}, concurrency: ${modelConfig.concurrency}`);
    const chunks = processSourcesWithChunking(sources, modelConfig.chunkSize);
    console.log(`[Stage 1/4] Created ${chunks.length} semantic chunks`);
    
    const allTopics = await extractTopicsParallel(chunks, model, baseURL, apiKey, modelConfig, language);
    console.log(`[Stage 1/4] ✓ Extracted ${allTopics.length} unique topics`);
    console.log(`[Stage 1/4] Time elapsed: ${((Date.now() - startTime) / 1000).toFixed(1)}s\n`);

    if (allTopics.length === 0) {
      console.error("[Mindmap] ERROR: No topics extracted from sources");
      console.error("[Mindmap] Debug info:");
      console.error(`  - Chunks created: ${chunks.length}`);
      console.error(`  - Model: ${model} (${modelConfig.modelSize}b)`);
      console.error(`  - Max tokens: ${modelConfig.maxTokensExtraction}`);
      console.error(`  - Concurrency: ${modelConfig.concurrency}`);
      console.error(`  - First chunk length: ${chunks[0]?.content?.length || 0} chars`);
      throw new Error("No topics extracted from sources. Check console logs for details.");
    }
    
    // STAGE 2: Hierarchical Organization
    console.log(`[Stage 2/4] Organizing topics into hierarchical structure...`);
    const hierarchyData = await createTopicHierarchy(allTopics, model, baseURL, apiKey, modelConfig.maxTokensOrganization, language);
    const categories = hierarchyData.categories || [];
    console.log(`[Stage 2/4] ✓ Created ${categories.length} main categories`);
    console.log(`[Stage 2/4] Time elapsed: ${((Date.now() - startTime) / 1000).toFixed(1)}s\n`);

    // STAGE 3: Detail Enrichment
    console.log(`[Stage 3/4] Enriching categories with source details...`);
    const fullContent = chunks.map(c => c.content).join("\n\n");
    const enrichedNodes = await enrichCategoriesWithDetails(
      categories,
      fullContent,
      model,
      baseURL,
      apiKey,
      modelConfig.maxTokensOrganization,
      language
    );
    console.log(`[Stage 3/4] ✓ Enriched ${enrichedNodes.length} category nodes`);
    console.log(`[Stage 3/4] Time elapsed: ${((Date.now() - startTime) / 1000).toFixed(1)}s\n`);

    // STAGE 4: Final Unification
    console.log(`[Stage 4/4] Creating final unified mindmap...`);
    const mainTitle = sources[0]?.title || sources[0]?.url || "Document Analysis";
    const finalRoot = await createFinalMindmap(
      enrichedNodes,
      mainTitle,
      model,
      baseURL,
      apiKey,
      modelConfig.maxTokensRefinement,
      language
    );
    console.log(`[Stage 4/4] ✓ Final mindmap created`);
    console.log(`[Stage 4/4] Time elapsed: ${((Date.now() - startTime) / 1000).toFixed(1)}s\n`);

    const totalTime = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`========================================`);
    console.log(`[Mindmap] Processing Complete!`);
    console.log(`[Mindmap] Total Time: ${totalTime}s`);
    console.log(`========================================\n`);

    return NextResponse.json({
      notebookId,
      generatedAt: Date.now(),
      root: finalRoot,
      meta: {
        processingTimeSeconds: parseFloat(totalTime),
        stages: 4,
        chunksProcessed: chunks.length,
        topicsExtracted: allTopics.length,
        categoriesCreated: categories.length,
        model: model,
      },
    });
  } catch (error) {
    console.error("\n[Mindmap] ERROR:", error);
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
