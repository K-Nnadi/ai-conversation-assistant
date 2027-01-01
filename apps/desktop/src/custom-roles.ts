export interface CustomInterviewRole {
  family: string;
  title: string;
}

const STORAGE_KEY = "conversation-assistant-custom-roles";
const MAX_CUSTOM_ROLES = 40;
const MAX_TITLE = 120;

export function loadCustomInterviewRoles(): CustomInterviewRole[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return normalizeCustomInterviewRoles(parsed);
  } catch {
    return [];
  }
}

export function saveCustomInterviewRole(
  family: string,
  title: string,
): CustomInterviewRole[] {
  const next = normalizeCustomInterviewRoles([
    ...loadCustomInterviewRoles(),
    { family, title },
  ]);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function customRolesForFamily(
  family: string,
  roles = loadCustomInterviewRoles(),
): string[] {
  const field = family.trim();
  return roles
    .filter((role) => role.family === field)
    .map((role) => role.title);
}

export function customFamilyNames(
  roles = loadCustomInterviewRoles(),
): string[] {
  return [...new Set(roles.map((role) => role.family).filter(Boolean))];
}

function normalizeCustomInterviewRoles(value: unknown[]): CustomInterviewRole[] {
  const seen = new Set<string>();
  const roles: CustomInterviewRole[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const family =
      "family" in entry && typeof entry.family === "string"
        ? entry.family.trim().slice(0, MAX_TITLE)
        : "";
    const title =
      "title" in entry && typeof entry.title === "string"
        ? entry.title.trim().slice(0, MAX_TITLE)
        : "";
    if (!family || !title) {
      continue;
    }
    const key = `${family.toLowerCase()}::${title.toLowerCase()}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    roles.push({ family, title });
    if (roles.length >= MAX_CUSTOM_ROLES) {
      break;
    }
  }
  return roles;
}
