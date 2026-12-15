import { describe, expect, it } from 'vitest';
import { compileAccessValidation } from '../engine/accessValidation.mjs';

describe('Access field validation rules', () => {
  it('compiles Access Between and chained range comparisons', () => {
    expect(compileAccessValidation('Between 0 And 120', 35, 'sqlite')).toEqual({ sql: '(? BETWEEN 0 AND 120)', params: [35] });
    expect(compileAccessValidation('>= 0 And <= 120', 35, 'sqlite')).toEqual({ sql: '(? >= 0) AND (? <= 120)', params: [35, 35] });
  });

  it('compiles In and Like rules while translating Access wildcards for SQLite', () => {
    expect(compileAccessValidation('In ("Admin", "User")', 'Admin', 'sqlite')).toEqual({ sql: "(? IN ('Admin', 'User'))", params: ['Admin'] });
    expect(compileAccessValidation('Like "OA-*"', 'OA-204', 'sqlite')).toEqual({ sql: "(? LIKE 'OA-%')", params: ['OA-204'] });
  });

  it('preserves logical OR and null checks', () => {
    expect(compileAccessValidation('>= 18 Or Is Null', 17, 'sqlite')).toEqual({ sql: '(? >= 18) OR (? IS NULL)', params: [17, 17] });
  });

  it('rejects unsupported expressions instead of silently bypassing the rule', () => {
    expect(() => compileAccessValidation('Len([Code]) > 2', 'OA', 'sqlite')).toThrow(/Unsupported validation expression/);
  });
});
