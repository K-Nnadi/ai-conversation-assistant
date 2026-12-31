/**
 * Cross-entity convention for `metadata` JSON on {@link BaseDbEntity}.
 *
 * External identifiers that are not the numeric primary key live here, for example
 * `metadata.providers.auth.externalId` for a development or Firebase subject and
 * `metadata.providers.stripe.externalId` for a Stripe event id.
 */

export type ExternalProviderSlug = string;

export interface ExternalProviderMetadata {
  externalId?: string;
  [extra: string]: unknown;
}

export interface EntityMetadataCore {
  source?: string;
  providers?: Partial<Record<ExternalProviderSlug, ExternalProviderMetadata>>;
  tags?: string[];
}

export type EntityMetadata = EntityMetadataCore & Record<string, unknown>;

export const ENTITY_METADATA_PROVIDER = {
  AUTH: "auth",
  STRIPE: "stripe",
} as const;

export type KnownMetadataProviderSlug =
  (typeof ENTITY_METADATA_PROVIDER)[keyof typeof ENTITY_METADATA_PROVIDER];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value != null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  );
}

function shallowClonePlain(
  base: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!isPlainObject(base)) {
    return {};
  }
  return { ...base };
}

export function deepMergeEntityMetadata(
  base: Record<string, unknown> | null | undefined,
  patch: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (patch == null || typeof patch !== "object" || Array.isArray(patch)) {
    return shallowClonePlain(base);
  }
  const result = shallowClonePlain(base);

  for (const key of Object.keys(patch)) {
    const patchValue = patch[key];
    if (patchValue === undefined) {
      continue;
    }
    if (patchValue === null) {
      result[key] = null;
      continue;
    }
    if (Array.isArray(patchValue)) {
      result[key] = patchValue.slice();
      continue;
    }
    if (patchValue instanceof Date) {
      result[key] = patchValue;
      continue;
    }
    if (isPlainObject(patchValue)) {
      const baseValue = result[key];
      const baseSub = isPlainObject(baseValue) ? baseValue : {};
      result[key] = deepMergeEntityMetadata(baseSub, patchValue);
      continue;
    }
    result[key] = patchValue;
  }
  return result;
}

export function authMetadata(authSubject: string): EntityMetadata {
  return {
    source: "auth",
    providers: {
      auth: { externalId: authSubject },
    },
  };
}

export function stripeMetadata(stripeEventId: string): EntityMetadata {
  return {
    source: "stripe",
    providers: {
      stripe: { externalId: stripeEventId },
    },
  };
}
