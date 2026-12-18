import { describe, expect, it } from 'vitest';
import { reportError, startMonitoring } from './monitoring';

describe('monitoring', () => {
  it('stays off without a DSN', async () => {
    await expect(startMonitoring()).resolves.toBeNull();
    expect(() => {
      reportError(new Error('boom'));
    }).not.toThrow();
  });
});
