export interface ProcessingProgress {
  stage: string;
  stageNumber: number;
  totalStages: number;
  progress: number; // 0-100
  details?: string;
}

export type ProgressCallback = (progress: ProcessingProgress) => void;

/**
 * Model configuration based on model size
 */
export interface ModelConfig {
  chunkSize: number;        // Characters per chunk
  maxTokensExtraction: number;  // For topic/point extraction
  maxTokensOrganization: number; // For organizing/structuring
  maxTokensRefinement: number;   // For final refinement
  concurrency: number;      // Parallel processing limit
  modelSize: number;       // Extracted model size (3, 7, 14, etc.)
}

/**
 * Automatically detect model size and return optimal configuration
 * Works with any model: 1b, 2b, 3b, 7b, 8b, 14b, 32b, etc.
 */
export function getModelConfig(modelName: string): ModelConfig {
  // Extract model size from name (e.g., "qwen2.5:3b-instruct" -> 3)
  const sizeMatch = modelName.match(/(\d+)b/i);
  const modelSize = sizeMatch ? parseInt(sizeMatch[1], 10) : 7; // Default to 7b if not found
  
  // Adaptive configuration based on model size
  if (modelSize <= 3) {
    // Small models (1b, 2b, 3b): Conservative settings
    return {
      chunkSize: 12000,
      maxTokensExtraction: 1500,
      maxTokensOrganization: 3000,
      maxTokensRefinement: 4000,
      concurrency: 1, // Sequential to avoid overload
      modelSize,
    };
  } else if (modelSize <= 7) {
    // Medium models (4b, 5b, 6b, 7b): Balanced settings
    return {
      chunkSize: 20000,
      maxTokensExtraction: 2000,
      maxTokensOrganization: 4000,
      maxTokensRefinement: 6000,
      concurrency: 2, // Moderate parallelism
      modelSize,
    };
  } else if (modelSize <= 14) {
    // Large models (8b, 9b, 10b, 14b): Aggressive settings
    return {
      chunkSize: 24000,
      maxTokensExtraction: 3000,
      maxTokensOrganization: 6000,
      maxTokensRefinement: 8000,
      concurrency: 2, // Can handle more, but keep stable
      modelSize,
    };
  } else {
    // Very large models (16b, 32b, etc.): Maximum settings
    return {
      chunkSize: 32000,
      maxTokensExtraction: 4000,
      maxTokensOrganization: 8000,
      maxTokensRefinement: 12000,
      concurrency: 3, // Can handle high parallelism
      modelSize,
    };
  }
}

/**
 * Retry with exponential backoff
 */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  maxRetries: number = 3,
  initialDelay: number = 5000
): Promise<T> {
  let lastError: Error;
  
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;
      
      if (attempt < maxRetries) {
        const delay = initialDelay * Math.pow(1.5, attempt); // Slower backoff
        console.log(`[Retry] Attempt ${attempt + 1}/${maxRetries} failed. Waiting ${(delay/1000).toFixed(1)}s before retry...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      } else {
        console.error(`[Retry] All ${maxRetries} retry attempts failed`);
      }
    }
  }
  
  throw lastError!;
}

/**
 * Process chunks in parallel with concurrency limit
 */
export async function processChunksInParallel<T, R>(
  chunks: T[],
  processor: (chunk: T, index: number) => Promise<R>,
  concurrency: number = 2,
  onProgress?: (completed: number, total: number) => void
): Promise<R[]> {
  const results: R[] = new Array(chunks.length);
  let completed = 0;
  let currentIndex = 0;

  const workers = Array(Math.min(concurrency, chunks.length))
    .fill(null)
    .map(async () => {
      while (currentIndex < chunks.length) {
        const index = currentIndex++;
        const chunk = chunks[index];
        
        try {
          results[index] = await processor(chunk, index);
          completed++;
          onProgress?.(completed, chunks.length);
        } catch (error) {
          console.error(`Error processing chunk ${index}:`, error);
          throw error;
        }
      }
    });

  await Promise.all(workers);
  return results;
}

/**
 * Optimized Qwen prompt builder
 */
export function buildQwenPrompt(task: string, content: string, format: 'json' | 'text' = 'json'): string {
  const jsonInstruction = format === 'json' 
    ? `\n\nIMPORTANT: Return ONLY valid JSON. No markdown, no code blocks, no explanations. Start with { and end with }.`
    : '';

  return `${task}

SOURCE CONTENT:
${content}

CRITICAL REQUIREMENTS:
- Analyze ALL the content above thoroughly
- Extract EVERY important detail, topic, and piece of information
- Do NOT skip or omit information
- Be comprehensive and detailed${jsonInstruction}`;
}

