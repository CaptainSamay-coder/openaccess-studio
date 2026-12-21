import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hasVipThemeUnlock, rememberVipThemeUnlock, verifyVipThemePin } from '../src/services/themeGate.mjs';

describe('VIP theme PIN gate', () => {
  const pin = '64072819';
  const hash = createHash('sha256').update(pin).digest('hex');

  it('accepts only the matching eight-digit PIN', async () => {
    await expect(verifyVipThemePin(pin, hash)).resolves.toBe(true);
    await expect(verifyVipThemePin('64072818', hash)).resolves.toBe(false);
  });

  it('rejects malformed PINs and invalid hashes', async () => {
    await expect(verifyVipThemePin('1234', hash)).resolves.toBe(false);
    await expect(verifyVipThemePin('1234567x', hash)).resolves.toBe(false);
    await expect(verifyVipThemePin(pin, 'not-a-hash')).resolves.toBe(false);
  });

  it('remembers successful unlock state without storing the PIN', () => {
    const values = new Map();
    const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    expect(hasVipThemeUnlock(storage)).toBe(false);
    rememberVipThemeUnlock(storage, '2026-12-20T12:00:00.000Z');
    expect(hasVipThemeUnlock(storage)).toBe(true);
    const saved = [...values.values()].join(' ');
    expect(saved).toContain('2026-12-20T12:00:00.000Z');
    expect(saved).not.toContain(pin);
  });

  it('fails closed for corrupt or invalid unlock history', () => {
    const storage = { getItem: () => '{bad json' };
    expect(hasVipThemeUnlock(storage)).toBe(false);
    expect(() => rememberVipThemeUnlock(storage, 'not a date')).toThrow();
  });
});
