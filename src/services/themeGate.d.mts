export function verifyVipThemePin(pin: string, expectedHash: string): Promise<boolean>;
export function hasVipThemeUnlock(storage?: Pick<Storage, 'getItem'>): boolean;
export function rememberVipThemeUnlock(storage?: Pick<Storage, 'setItem'>, unlockedAt?: string): void;
