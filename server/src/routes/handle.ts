import type { Request, RequestHandler } from 'express';
import { z } from 'zod';

export function handle(action: (req: Request) => unknown): RequestHandler {
  return async (req, res) => {
    try {
      res.json(await action(req));
    } catch (error) {
      const message = error instanceof z.ZodError ? 'Invalid profile, pack, snapshot or draft data.'
        : error instanceof Error && !('path' in error) ? error.message
        : 'Could not access profile, snapshot or configuration files. Check folder permissions and free space.';
      res.status(400).json({ error: message });
    }
  };
}
