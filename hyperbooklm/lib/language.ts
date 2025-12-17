export type SupportedLanguage = "en" | "ru";

/**
 * Detect language (Russian or English) from raw text.
 * Heuristic: count Cyrillic vs Latin characters on a sample of the text.
 */
export function detectLanguage(text: string | undefined | null): SupportedLanguage {
  if (!text) return "en";

  const sample = text.slice(0, 4000);
  let cyrillicCount = 0;
  let latinCount = 0;

  for (const ch of sample) {
    if (/[А-Яа-яЁё]/.test(ch)) {
      cyrillicCount++;
    } else if (/[A-Za-z]/.test(ch)) {
      latinCount++;
    }
  }

  if (cyrillicCount === 0 && latinCount === 0) {
    return "en";
  }

  // Add a small margin to avoid flipping on mixed content
  if (cyrillicCount > latinCount * 1.2) return "ru";
  if (latinCount > cyrillicCount * 1.2) return "en";

  return cyrillicCount >= latinCount ? "ru" : "en";
}

/**
 * Detect language from a list of sources.
 * Used for slides, mindmap, overview, etc.
 */
export function detectLanguageFromSources(sources: Array<{ status?: string; text?: string; content?: string }>): SupportedLanguage {
  if (!sources || sources.length === 0) return "en";

  const combined = sources
    .filter((s) => s && s.status === "success" && (s.text || s.content))
    .map((s) => (s.text || s.content || ""))
    .join("\n");

  return detectLanguage(combined);
}


