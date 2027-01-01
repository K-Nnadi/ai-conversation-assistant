const CHUNK_SIZE = 800;
const CHUNK_OVERLAP = 120;

export function chunkText(text: string): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return [];
  }
  if (normalized.length <= CHUNK_SIZE) {
    return [normalized];
  }

  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length) {
    const end = Math.min(normalized.length, start + CHUNK_SIZE);
    chunks.push(normalized.slice(start, end).trim());
    if (end >= normalized.length) {
      break;
    }
    start = Math.max(end - CHUNK_OVERLAP, start + 1);
  }
  return chunks.filter(Boolean);
}

export function retrieveRelevantChunks(
  chunks: string[],
  query: string,
  limit = 12,
): string[] {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((term) => term.trim())
    .filter((term) => term.length > 2);
  if (terms.length === 0) {
    return spreadChunks(chunks, limit);
  }

  const ranked = chunks
    .map((chunk) => {
      const haystack = chunk.toLowerCase();
      const score = terms.reduce(
        (total, term) => total + (haystack.includes(term) ? 1 : 0),
        0,
      );
      return { chunk, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit)
    .map((entry) => entry.chunk);

  // Interview questions such as "Tell me about yourself" often share no
  // keywords with a CV. Keep the selected sources available instead of
  // treating that as missing knowledge.
  if (ranked.length === 0) {
    return spreadChunks(chunks, limit);
  }
  if (ranked.length >= limit) {
    return ranked;
  }
  const extras = spreadChunks(
    chunks.filter((chunk) => !ranked.includes(chunk)),
    limit - ranked.length,
  );
  return [...ranked, ...extras];
}

function spreadChunks(chunks: string[], limit: number): string[] {
  if (limit <= 0 || chunks.length === 0) {
    return [];
  }
  if (chunks.length <= limit) {
    return chunks.slice(0, limit);
  }
  const headCount = Math.ceil(limit / 2);
  const tailCount = limit - headCount;
  const head = chunks.slice(0, headCount);
  const tail = chunks.slice(chunks.length - tailCount);
  return [...head, ...tail.filter((chunk) => !head.includes(chunk))];
}
