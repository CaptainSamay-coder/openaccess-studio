export async function verifyVipThemePin(pin, expectedHash) {
  if (!/^\d{8}$/.test(String(pin ?? '')) || !/^[a-f\d]{64}$/i.test(String(expectedHash ?? ''))) return false;
  if (!globalThis.crypto?.subtle) return false;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(pin)));
  const actualHash = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
  return actualHash === String(expectedHash).toLowerCase();
}
