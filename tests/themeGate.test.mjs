import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyVipThemePin } from '../src/services/themeGate.mjs';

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
});
