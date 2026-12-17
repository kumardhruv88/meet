import { problem, type ErrorCode } from '@watchalong/protocol';
import { z } from 'zod';
import { ProblemException } from './problem.filter.js';

/** Throws a Problem Details error with an optional human-readable detail. */
export function fail(code: ErrorCode, detail?: string): never {
  throw new ProblemException(problem(code, detail === undefined ? {} : { detail }));
}

export const UuidParam = z.uuid();
