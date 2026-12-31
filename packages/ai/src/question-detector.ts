export interface QuestionDetection {
  detected: boolean;
  text: string;
  confidence: number;
}

const INTERROGATIVE_START =
  /^(who|what|when|where|why|how|which|whom|whose|can|could|would|will|shall|should|do|does|did|is|are|was|were|am|may|might|have|has|had)\b/i;

const REQUEST_PATTERNS: Array<{ pattern: RegExp; confidence: number }> = [
  { pattern: /\btell me\b/i, confidence: 0.86 },
  { pattern: /\bwalk me through\b/i, confidence: 0.88 },
  { pattern: /\bexplain\b/i, confidence: 0.8 },
  { pattern: /\bdescribe\b/i, confidence: 0.78 },
  { pattern: /\bgive (me )?(an |a )?(example|overview|summary)\b/i, confidence: 0.8 },
  { pattern: /\bwhat about\b/i, confidence: 0.82 },
  { pattern: /\bhow about\b/i, confidence: 0.82 },
];

export function detectQuestion(raw: string): QuestionDetection {
  const text = raw.trim().replace(/\s+/g, " ");
  if (text.length < 8) {
    return { detected: false, text, confidence: 0 };
  }

  const sentences = splitSentences(text);
  for (let index = sentences.length - 1; index >= 0; index -= 1) {
    const sentence = sentences[index]?.trim() ?? "";
    const detection = detectSentence(sentence);
    if (detection.detected) {
      return detection;
    }
  }

  return { detected: false, text, confidence: 0 };
}

function detectSentence(sentence: string): QuestionDetection {
  const text = sentence.trim();
  if (text.length < 8) {
    return { detected: false, text, confidence: 0 };
  }

  if (text.endsWith("?")) {
    return { detected: true, text, confidence: 0.96 };
  }

  const words = text.split(" ").filter(Boolean);
  if (INTERROGATIVE_START.test(text) && words.length >= 4) {
    return { detected: true, text, confidence: 0.84 };
  }

  for (const candidate of REQUEST_PATTERNS) {
    if (candidate.pattern.test(text) && words.length >= 4) {
      return { detected: true, text, confidence: candidate.confidence };
    }
  }

  return { detected: false, text, confidence: 0 };
}

function splitSentences(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [text];
}
