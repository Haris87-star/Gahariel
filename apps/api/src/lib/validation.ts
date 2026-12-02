import type { Context } from 'hono';
import type { z } from 'zod';
import type { AppEnv } from '../types.js';

export class ApiValidationError extends Error {
  readonly details: Record<string, unknown>;

  constructor(message: string, details: Record<string, unknown>) {
    super(message);
    this.name = 'ApiValidationError';
    this.details = details;
  }
}

export async function parseValidatedJson<T extends z.ZodTypeAny>(
  c: Context<AppEnv>,
  schema: T,
): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new ApiValidationError('Invalid JSON request body.', {});
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiValidationError('Request validation failed.', {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}
