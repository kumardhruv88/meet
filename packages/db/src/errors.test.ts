import { describe, expect, it, vi } from 'vitest';
import { isNotFound, isUniqueViolation, retryOnUniqueViolation } from './errors.js';
import { Prisma } from './generated/client.js';

const known = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('x', { code, clientVersion: 'test' });

describe('error helpers', () => {
  it('classifies Prisma error codes', () => {
    expect(isUniqueViolation(known('P2002'))).toBe(true);
    expect(isUniqueViolation(known('P2025'))).toBe(false);
    expect(isUniqueViolation(new Error('P2002'))).toBe(false);
    expect(isNotFound(known('P2025'))).toBe(true);
    expect(isNotFound(known('P2002'))).toBe(false);
  });
});

describe('retryOnUniqueViolation', () => {
  it('retries unique violations until success', async () => {
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(known('P2002'))
      .mockRejectedValueOnce(known('P2002'))
      .mockResolvedValue('ok');
    await expect(retryOnUniqueViolation(fn, 5)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('gives up after the attempt budget', async () => {
    const fn = vi.fn<() => Promise<string>>().mockRejectedValue(known('P2002'));
    await expect(retryOnUniqueViolation(fn, 3)).rejects.toMatchObject({ code: 'P2002' });
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('does not retry other errors', async () => {
    const fn = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('boom'));
    await expect(retryOnUniqueViolation(fn, 5)).rejects.toThrow('boom');
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
