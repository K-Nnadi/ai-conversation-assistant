export const MAX_DEFAULT_SOURCES = 3;
export const DEFAULT_LIMIT_MESSAGE = "You can keep up to 3 default resources.";

export function normalizeSourceIds(ids: unknown): number[] {
  if (!Array.isArray(ids)) {
    return [];
  }
  const unique: number[] = [];
  for (const id of ids) {
    if (typeof id === "number" && Number.isInteger(id) && id > 0 && !unique.includes(id)) {
      unique.push(id);
    }
  }
  return unique;
}

export function normalizeDefaultSourceIds(ids: unknown): number[] {
  return normalizeSourceIds(ids).slice(0, MAX_DEFAULT_SOURCES);
}

export function toggleDefaultSource(
  current: number[],
  sourceId: number,
): { ids: number[]; error: string | null } {
  const ids = normalizeDefaultSourceIds(current);
  if (ids.includes(sourceId)) {
    return { ids: ids.filter((id) => id !== sourceId), error: null };
  }
  if (ids.length >= MAX_DEFAULT_SOURCES) {
    return { ids, error: DEFAULT_LIMIT_MESSAGE };
  }
  return { ids: [...ids, sourceId], error: null };
}

export function initialStartSelection(
  selectedSourceIds: number[],
  defaultSourceIds: number[],
): number[] {
  return [
    ...new Set([
      ...normalizeDefaultSourceIds(defaultSourceIds),
      ...normalizeSourceIds(selectedSourceIds),
    ]),
  ];
}

export function pruneMissingSourceIds(
  ids: number[],
  availableIds: number[],
): number[] {
  const available = new Set(availableIds);
  return normalizeSourceIds(ids).filter((id) => available.has(id));
}
