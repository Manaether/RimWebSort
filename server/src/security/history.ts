import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { localPath } from './filesystem.js';
import { writeJsonAtomic } from '../config.js';

interface SecurityEvent { at: string; event: string }
interface State { events: SecurityEvent[]; retention: number; sources: Record<string, 'trusted' | 'blocked'> }

const schema = z.object({
  events: z.array(z.object({ at: z.string(), event: z.string().max(128) })).max(150),
  retention: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  sources: z.record(z.string(), z.enum(['trusted', 'blocked'])),
});

export function history(dataDir: string) {
  const file = path.join(dataDir, 'security.json');
  function load(): State {
    if (!fs.existsSync(localPath(file))) return { events: [], retention: 30, sources: {} };
    const data = schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
    const count = data.events.length;
    data.events = data.events.filter(row => Date.parse(row.at) > Date.now() - data.retention * 86400000);
    if (data.events.length !== count) writeJsonAtomic(file, data);
    return data;
  }
  function record(event: string) {
    // Only fixed event names. No URLs, filenames, headers, request content or account identifiers.
    const data = load();
    const last = data.events[0];
    if (last?.event === event && Date.now() - Date.parse(last.at) < 5000) return;
    data.events.unshift({ at: new Date().toISOString(), event });
    data.events.length = Math.min(150, data.events.length);
    writeJsonAtomic(file, data);
  }
  function log(event: string) {
    try { record(event); } catch { /* Logging must never block enforcement. */ }
  }
  return { load, log, save: (state: State) => writeJsonAtomic(file, state) };
}
