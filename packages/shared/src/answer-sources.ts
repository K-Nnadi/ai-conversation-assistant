export function uniqueAnswerSources<T extends { sourceId: number; title: string }>(
  sources: T[],
): T[] {
  const seenIds = new Set<number>();
  const seenTitles = new Set<string>();
  const unique: T[] = [];
  for (const source of sources) {
    const title = source.title.trim().toLowerCase();
    if (seenIds.has(source.sourceId) || (title.length > 0 && seenTitles.has(title))) {
      continue;
    }
    seenIds.add(source.sourceId);
    if (title.length > 0) {
      seenTitles.add(title);
    }
    unique.push(source);
  }
  return unique;
}
