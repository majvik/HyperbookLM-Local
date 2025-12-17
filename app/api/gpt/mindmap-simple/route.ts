import { NextRequest, NextResponse } from "next/server";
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
  baseURL: string,
  apiKey: string,
  model: string,
  rawResponse: string,
  schema: string
): Promise<any> {
  console.log("[Mindmap] Attempting JSON repair...");
  
  const repairPrompt = `Convert this text into valid JSON. The text may contain explanations or errors. Extract or generate ONLY the JSON object that matches this schema:

${schema}

Raw response to convert:
${rawResponse.substring(0, 2000)}

CRITICAL: Output ONLY valid JSON. Start with { and end with }. No explanations, no markdown, no text outside JSON.`;

  try {
    const repairResponse = await Promise.race([
      fetch(`${baseURL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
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
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("JSON repair timeout")), 60000)
      ),
    ]) as any;

    const repairData = await repairResponse.json();
    const repairContent = repairData.choices?.[0]?.message?.content || "";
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
    console.error("[Mindmap] JSON repair failed:", error);
    throw error;
  }
}

function validateMindmap(root: any): { valid: boolean; errors: string[]; depth: number } {
  const errors: string[] = [];
  let depth = 0;

  if (!root || typeof root !== "object") {
    errors.push("Root must be an object");
    return { valid: false, errors, depth: 0 };
  }

  if (!root.title || typeof root.title !== "string") {
    errors.push("Root must have a title (string)");
  }

  function calculateDepth(node: any, currentDepth: number): number {
    if (!node.children || !Array.isArray(node.children) || node.children.length === 0) {
      return currentDepth;
    }
    return Math.max(...node.children.map((child: any) => calculateDepth(child, currentDepth + 1)));
  }

  depth = calculateDepth(root, 1);

  if (depth < 3) {
    errors.push(`Mindmap depth is ${depth}, minimum required is 3 (root → branch → subbranch)`);
  }

  return { valid: errors.length === 0, errors, depth };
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

    console.log(`\n[Mindmap] Simple single-stage processing`);
    console.log(`[Mindmap] Model: ${model}`);
    console.log(`[Mindmap] Provider: ${baseURL}`);
    console.log(`[Mindmap] Sources: ${sources.length}`);

    const content = buildContentFromSources(sources, MAX_CONTEXT_CHARS);
    console.log(`[Mindmap] Content length: ${content.length} chars`);

    const systemPrompt = `You are a mindmap generator. You MUST output ONLY valid JSON.

CRITICAL REQUIREMENTS:
1. Output MUST start with { and end with }
2. Output MUST have a "title" key at the root (string)
3. Output MAY have a "children" array (array of nodes)
4. Each child node MUST have "title" (string) and MAY have "children" (array)
5. Create hierarchical structure with at least 3 levels: root → branch → subbranch
6. NO explanations, NO markdown, NO text outside JSON
7. If you output ANY character outside JSON, it is an ERROR

Example format:
{"title":"Document Main Topic","children":[{"title":"Chapter 1","children":[{"title":"Section 1.1"},{"title":"Section 1.2"}]},{"title":"Chapter 2","children":[{"title":"Section 2.1"}]}]}

RULES:
- Start with {"title":
- End with }
- NO other text before or after
- Use ONLY information from the provided content
- Do NOT invent or add external knowledge
- Minimum 3 levels of hierarchy required`;

    const userPrompt = `Create a hierarchical mindmap from this content. Output ONLY valid JSON with "title" and "children":\n\n${content}`;

    // Log final payload for debugging
    console.log(`[Mindmap] Final payload to model:`);
    console.log(`  - Model: ${model}`);
    console.log(`  - Temperature: 0`);
    console.log(`  - Max tokens: 4000`);
    console.log(`  - System prompt (first 500 chars): ${systemPrompt.substring(0, 500)}`);
    console.log(`  - User prompt (first 500 chars): ${userPrompt.substring(0, 500)}`);

    const requestBody = {
      model,
      max_tokens: 4000,
      temperature: 0, // Жёстко 0 для структурных задач
      messages: [
        {
          role: "system",
          content: systemPrompt,
        },
        {
          role: "user",
          content: userPrompt,
        },
      ],
    };

    const response = await Promise.race([
      fetch(`${baseURL}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(requestBody),
      }),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("LLM request timeout")), LLM_TIMEOUT_MS)
      ),
    ]) as any;

    if (!response.ok) {
      const errorText = await response.text();
      console.error("[Mindmap] API error:", errorText);
      throw new Error(`API error: ${response.status}`);
    }

    const data = await response.json();
    let rawContent = data.choices?.[0]?.message?.content || "{}";
    console.log("[Mindmap] Raw model response (first 500 chars):", rawContent.substring(0, 500));
    
    // Remove code fences and trim
    rawContent = rawContent
      .replace(/```json\s*/gi, "")
      .replace(/```/g, "")
      .replace(/<json>([\s\S]*?)<\/json>/gi, "$1")
      .trim();

    let parsed;
    let needsRepair = false;
    
    try {
      // Try direct parse first
      parsed = JSON.parse(rawContent);
      console.log("[Mindmap] Parsed successfully. Keys:", Object.keys(parsed));
      console.log("[Mindmap] Has title:", !!parsed.title);
    } catch (e) {
      console.error("[Mindmap] Parse error (first attempt):", e);
      needsRepair = true;

      // Try to extract the first JSON object from the text
      const match = rawContent.match(/(\{[\s\S]*\})/);
      if (match) {
        try {
          parsed = JSON.parse(match[0]);
          console.log("[Mindmap] Extracted JSON from text");
        } catch (e2) {
          console.error("[Mindmap] Parse error (extracted JSON):", e2);
          needsRepair = true;
        }
      } else {
        console.error("[Mindmap] No JSON object found in response");
        needsRepair = true;
      }
    }

    // JSON Repair fallback
    if (needsRepair && !parsed) {
      try {
        const schema = `{"title": "string", "children": [{"title": "string", "children": [{"title": "string"}]}]}`;
        parsed = await repairJsonResponse(baseURL, apiKey, model, rawContent, schema);
        console.log("[Mindmap] JSON repair successful");
      } catch (repairError) {
        console.error("[Mindmap] JSON repair failed, using fallback generation");
        // Fallback: build a simple mindmap directly from source content
        const fallbackText = content;
        const sentences = fallbackText
          .split(/[\.\!\?]\s+/)
          .map(s => s.trim())
          .filter(s => s.length > 20)
          .slice(0, 12);

        const children = sentences.map((s) => ({
          title: s.length > 120 ? s.slice(0, 117) + "..." : s,
        }));

        parsed = {
          title: sources[0]?.title || "Document",
          children: children.length > 0 ? children : [{ title: "Mindmap generated from text" }],
        };
      }
    }

    const root = parsed.title ? parsed : (parsed.root || parsed);
    
    if (!root.title) {
      console.warn("[Mindmap] WARNING: root has no title!");
      root.title = sources[0]?.title || "Document";
    }

    // Validation
    const validation = validateMindmap(root);
    if (!validation.valid) {
      console.warn("[Mindmap] Validation failed:", validation.errors);
      console.log(`[Mindmap] Current depth: ${validation.depth}`);
      
      // Try one retry with enhanced prompt if validation fails
      if (validation.depth < 3) {
        console.log("[Mindmap] Attempting retry with enhanced prompt for depth...");
        try {
          const retryResponse = await Promise.race([
            fetch(`${baseURL}/chat/completions`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${apiKey}`,
              },
              body: JSON.stringify({
                model,
                max_tokens: 4000,
                temperature: 0,
                messages: [
                  {
                    role: "system",
                    content: systemPrompt + "\n\nCRITICAL: You MUST create at least 3 levels of hierarchy (root → branch → subbranch). This is mandatory.",
                  },
                  {
                    role: "user",
                    content: userPrompt + "\n\nIMPORTANT: Ensure the mindmap has at least 3 levels of depth.",
                  },
                ],
              }),
            }),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error("Retry timeout")), LLM_TIMEOUT_MS)
            ),
          ]) as any;

          if (retryResponse.ok) {
            const retryData = await retryResponse.json();
            let retryContent = retryData.choices?.[0]?.message?.content || "";
            retryContent = retryContent
              .replace(/```json\s*/gi, "")
              .replace(/```/g, "")
              .replace(/<json>([\s\S]*?)<\/json>/gi, "$1")
              .trim();

            const retryMatch = retryContent.match(/(\{[\s\S]*\})/);
            if (retryMatch) {
              try {
                const retryParsed = JSON.parse(retryMatch[1]);
                const retryRoot = retryParsed.title ? retryParsed : (retryParsed.root || retryParsed);
                const retryValidation = validateMindmap(retryRoot);
                if (retryValidation.valid || retryValidation.depth >= 3) {
                  console.log("[Mindmap] Retry successful with valid depth");
                  root.title = retryRoot.title || root.title;
                  root.children = retryRoot.children || root.children;
                }
              } catch (e) {
                console.error("[Mindmap] Retry parse failed:", e);
              }
            }
          }
        } catch (retryError) {
          console.error("[Mindmap] Retry failed:", retryError);
        }
      }
    }

    const totalTime = ((Date.now() - startTime) / 1000).toFixed(2);
    console.log(`[Mindmap] Complete in ${totalTime}s`);
    console.log(`[Mindmap] Final depth: ${validateMindmap(root).depth} levels\n`);

    return NextResponse.json({
      notebookId,
      generatedAt: Date.now(),
      root: root,
      meta: {
        processingTimeSeconds: parseFloat(totalTime),
        model: model,
        depth: validateMindmap(root).depth,
      },
    });
  } catch (error) {
    console.error("[Mindmap] ERROR:", error);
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
