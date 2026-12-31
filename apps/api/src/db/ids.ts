export type EntityId = number;

export function parseEntityId(value: string | number | null | undefined): EntityId {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error("Invalid id");
  }
  return parsed;
}

export function parseEntityIdList(values: unknown): EntityId[] {
  if (!Array.isArray(values)) {
    return [];
  }
  return values.map((value) => parseEntityId(value as string | number));
}

export function toEntityId(value: unknown): EntityId {
  return parseEntityId(value as string | number);
}
