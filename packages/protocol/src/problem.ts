import { z } from 'zod';

/**
 * Error format shared by REST responses and realtime acks: RFC 9457
 * "Problem Details" plus a stable machine-readable `code` (docs/07 §2).
 */

export const ERROR_CODES = {
  VALIDATION_FAILED: { status: 400, title: 'Validation failed' },
  BAD_MESSAGE: { status: 400, title: 'Malformed message' },
  UNAUTHENTICATED: { status: 401, title: 'Authentication required' },
  FORBIDDEN: { status: 403, title: 'Not allowed' },
  NOT_FOUND: { status: 404, title: 'Not found' },
  CONFLICT: { status: 409, title: 'Conflict' },
  ROOM_LOCKED: { status: 423, title: 'Room is locked' },
  ROOM_FULL: { status: 409, title: 'Room is full' },
  PAYLOAD_TOO_LARGE: { status: 413, title: 'Payload too large' },
  RATE_LIMITED: { status: 429, title: 'Too many requests' },
  INTERNAL: { status: 500, title: 'Something went wrong' },
  UNAVAILABLE: { status: 503, title: 'Service unavailable' },
} as const satisfies Record<string, { status: number; title: string }>;

export type ErrorCode = keyof typeof ERROR_CODES;

const errorCodeValues = Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]];

export const FieldError = z.object({
  path: z.string().max(200),
  message: z.string().max(500),
});
export type FieldError = z.infer<typeof FieldError>;

export const ProblemDetails = z.object({
  type: z.string().max(300),
  title: z.string().max(200),
  status: z.number().int().min(400).max(599),
  code: z.enum(errorCodeValues),
  detail: z.string().max(2_000).optional(),
  traceId: z.string().max(100).optional(),
  errors: z.array(FieldError).max(100).optional(),
});
export type ProblemDetails = z.infer<typeof ProblemDetails>;

const PROBLEM_TYPE_BASE = 'https://watchalong.app/problems/';

export function problem(
  code: ErrorCode,
  extra: { detail?: string; traceId?: string; errors?: FieldError[] } = {},
): ProblemDetails {
  const { status, title } = ERROR_CODES[code];
  return {
    type: `${PROBLEM_TYPE_BASE}${code.toLowerCase().replaceAll('_', '-')}`,
    title,
    status,
    code,
    ...(extra.detail === undefined ? {} : { detail: extra.detail }),
    ...(extra.traceId === undefined ? {} : { traceId: extra.traceId }),
    ...(extra.errors === undefined ? {} : { errors: extra.errors }),
  };
}

/** Converts zod issues into field errors (paths like `d.position`). */
export function fieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.slice(0, 100).map((issue) => ({
    path: issue.path.map(String).join('.') || '(root)',
    message: issue.message,
  }));
}
