export interface ChunkConfig {
  maxChunkSize: number;
  overlapSize: number;
  preserveSemanticBoundaries: boolean;
}

export interface ProcessedChunk {
  content: string;
  index: number;
  totalChunks: number;
  sourceId: number;
  sourceTitle: string;
  sourceUrl: string;
  startPosition: number;
  endPosition: number;
}

/**
 * Semantic boundary detection for intelligent chunking
 */
function findSemanticBoundary(text: string, preferredPosition: number, searchRadius: number = 800): number {
  const searchStart = Math.max(0, preferredPosition - searchRadius);
  const searchEnd = Math.min(text.length, preferredPosition + searchRadius);
  const segment = text.slice(searchStart, searchEnd);

  // Priority order for boundaries
  const boundaries = [
    { pattern: /\n#{1,6}\s+/g, priority: 10 }, // Markdown headers
    { pattern: /\n\n+/g, priority: 9 }, // Paragraph breaks
    { pattern: /\.\s+(?=[A-Z])/g, priority: 8 }, // Sentence ends (capital after)
    { pattern: /[.!?]\s/g, priority: 7 }, // Any sentence end
    { pattern: /;\s/g, priority: 6 }, // Semicolon
    { pattern: /,\s/g, priority: 5 }, // Comma
    { pattern: /\s/g, priority: 1 }, // Any whitespace
  ];

  let bestBoundary = preferredPosition;
  let bestPriority = 0;
  let bestDistance = Infinity;

  for (const { pattern, priority } of boundaries) {
    let match;
    pattern.lastIndex = 0; // Reset regex
    while ((match = pattern.exec(segment)) !== null) {
      const absolutePos = searchStart + match.index;
      const distance = Math.abs(absolutePos - preferredPosition);
      
      // Prefer higher priority, or closer distance for same priority
      if (priority > bestPriority || (priority === bestPriority && distance < bestDistance)) {
        bestBoundary = absolutePos + match[0].length;
        bestPriority = priority;
        bestDistance = distance;
      }
    }
    
    // If we found a high-priority boundary, use it
    if (bestPriority >= 8) break;
  }

  return bestBoundary;
}

/**
 * Advanced semantic chunking with overlap and boundary detection
 */
export function semanticChunking(
  text: string,
  config: ChunkConfig = {
    maxChunkSize: 32000, // ~8K tokens for Qwen 2.5 (32K context) - larger chunks = fewer requests
    overlapSize: 2000,
    preserveSemanticBoundaries: true,
  }
): string[] {
  if (text.length <= config.maxChunkSize) {
    return [text];
  }

  const chunks: string[] = [];
  let currentPos = 0;

  while (currentPos < text.length) {
    let endPos = Math.min(currentPos + config.maxChunkSize, text.length);

    // Find semantic boundary if enabled and not last chunk
    if (endPos < text.length && config.preserveSemanticBoundaries) {
      endPos = findSemanticBoundary(text, endPos);
    }

    chunks.push(text.slice(currentPos, endPos));
    
    // Next chunk starts with overlap, but not before current position
    const nextStart = endPos - config.overlapSize;
    currentPos = Math.max(nextStart, currentPos + Math.floor(config.maxChunkSize / 2));
  }

  return chunks;
}

/**
 * Process all sources with intelligent chunking
 */
export function processSourcesWithChunking(
  sources: any[],
  maxCharsPerChunk: number = 32000 // Increased to reduce number of chunks
): ProcessedChunk[] {
  const processedChunks: ProcessedChunk[] = [];

  console.log(`[Chunking] Processing ${sources.length} sources`);
  sources.forEach((s, i) => {
    console.log(`[Chunking] Source ${i + 1}: status="${s.status}", hasText=${!!s.text}, hasContent=${!!s.content}, textLength=${s.text?.length || 0}, contentLength=${s.content?.length || 0}`);
  });

  const validSources = sources.filter((s) => s.status === "success" && (s.text || s.content));
  console.log(`[Chunking] Valid sources after filter: ${validSources.length}`);

  validSources.forEach((source, sourceIdx) => {
    const fullText = source.text || source.content || "";
    console.log(`[Chunking] Source ${sourceIdx + 1}: processing ${fullText.length} chars`);
    
    const chunks = semanticChunking(fullText, {
      maxChunkSize: maxCharsPerChunk,
      overlapSize: 2000,
      preserveSemanticBoundaries: true,
    });
    
    console.log(`[Chunking] Source ${sourceIdx + 1}: created ${chunks.length} chunks`);

    let currentPosition = 0;
    chunks.forEach((chunk, chunkIdx) => {
      processedChunks.push({
        content: chunk,
        index: chunkIdx,
        totalChunks: chunks.length,
        sourceId: sourceIdx,
        sourceTitle: source.title || "Untitled",
        sourceUrl: source.url || "",
        startPosition: currentPosition,
        endPosition: currentPosition + chunk.length,
      });
      currentPosition += chunk.length - 2000; // Account for overlap
    });
  });

  console.log(`[Chunking] Total processed chunks: ${processedChunks.length}`);
  
  // Validate that we have meaningful content
  if (processedChunks.length > 0) {
    const totalChars = processedChunks.reduce((sum, chunk) => sum + chunk.content.length, 0);
    console.log(`[Chunking] Total content length: ${totalChars} chars`);
    
    if (totalChars < 100) {
      console.error(`[Chunking] ERROR: Almost no text content (${totalChars} chars)`);
      throw new Error(`Insufficient text content for processing. The document contains only ${totalChars} characters. Please ensure your PDF is text-based and contains actual content.`);
    }
    
    if (totalChars < 500) {
      console.warn(`[Chunking] Warning: Short document (${totalChars} chars). Results may be limited.`);
    }
  }
  
  return processedChunks;
}

/**
 * Strategic sampling for preview/summary
 */
export function strategicSampling(text: string, targetSize: number): string {
  if (text.length <= targetSize) return text;

  const sections = Math.floor(targetSize / 5);
  
  return [
    text.slice(0, sections * 2), // 40% from start
    `\n\n[... content continues ...]\n\n`,
    text.slice(Math.floor(text.length * 0.4), Math.floor(text.length * 0.4) + sections), // 20% from middle
    `\n\n[... more content ...]\n\n`,
    text.slice(-sections * 2), // 40% from end
  ].join('');
}

