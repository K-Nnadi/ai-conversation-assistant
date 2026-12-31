import * as SecureStore from "expo-secure-store";

const memory = new Map<string, string>();

async function canUseSecureStore(): Promise<boolean> {
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

export async function readSecret(key: string): Promise<string | null> {
  if (await canUseSecureStore()) {
    return SecureStore.getItemAsync(key);
  }
  return memory.get(key) ?? null;
}

export async function writeSecret(key: string, value: string): Promise<void> {
  if (await canUseSecureStore()) {
    await SecureStore.setItemAsync(key, value);
    return;
  }
  memory.set(key, value);
}

export async function deleteSecret(key: string): Promise<void> {
  if (await canUseSecureStore()) {
    await SecureStore.deleteItemAsync(key);
  }
  memory.delete(key);
}

export async function readJson<T>(key: string): Promise<T | null> {
  const raw = await readSecret(key);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  await writeSecret(key, JSON.stringify(value));
}
