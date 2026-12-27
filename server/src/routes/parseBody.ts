import type { Response } from 'express';
import type { z } from 'zod';

export function parseBody<T extends z.ZodType>(
  schema: T,
  body: unknown,
  res: Response
): z.output<T> | undefined {
  const parsed = schema.safeParse(body);
  if (parsed.success) return parsed.data;
  res.status(400).json({ error: parsed.error.issues.slice(0, 3).map(issue => issue.message).join(' • ') });
  return undefined;
}
