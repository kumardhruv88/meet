import type { PipeTransform } from '@nestjs/common';
import { fieldErrors, problem } from '@watchalong/protocol';
import type { z } from 'zod';
import { ProblemException } from './problem.filter.js';

/**
 * Validates a body, query or param against a zod schema and returns the parsed
 * (typed, defaulted, stripped) value. Failures become a 400 VALIDATION_FAILED
 * problem listing each field, e.g. `{ path: "name", message: "Too small" }`.
 *
 * Usage: `@Body(new ZodValidationPipe(CreateRoom)) body: CreateRoom`
 */
export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new ProblemException(
        problem('VALIDATION_FAILED', { errors: fieldErrors(result.error) }),
      );
    }
    return result.data;
  }
}
