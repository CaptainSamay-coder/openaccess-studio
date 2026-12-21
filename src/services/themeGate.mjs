export async function verifyVipThemePin(pin, expectedHash) {
  if (!/^\d{8}$/.test(String(pin ?? '')) || !/^[a-f\d]{64}$/i.test(String(expectedHash ?? ''))) return false;
  if (!globalThis.crypto?.subtle) return false;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(pin)));
  const actualHash = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
  return actualHash === String(expectedHash).toLowerCase();
}

const VIP_THEME_UNLOCK_STORAGE_KEY = 'oa_vip_aurora_unlock_v1';

export function hasVipThemeUnlock(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage?.getItem(VIP_THEME_UNLOCK_STORAGE_KEY) || 'null');
    return saved?.version === 1 && typeof saved.unlockedAt === 'string' && Number.isFinite(Date.parse(saved.unlockedAt));
  } catch {
    return false;
  }
}

export function rememberVipThemeUnlock(storage = globalThis.localStorage, unlockedAt = new Date().toISOString()) {
  if (!storage || !Number.isFinite(Date.parse(unlockedAt))) throw new Error('VIP theme unlock storage is unavailable.');
  storage.setItem(VIP_THEME_UNLOCK_STORAGE_KEY, JSON.stringify({ version: 1, unlockedAt }));
}
