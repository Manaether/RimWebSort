import { CORE_ID } from '#shared';
import fs from 'node:fs';
import type { LogEntryItem, ModRecord, ParsedLogResult } from '../types.js';

const MAX_READ_BYTES = 4 * 1024 * 1024;

function readTailUtf8(filePath: string): { text: string; sizeBytes: number; mtimeMs: number } {
  const stat = fs.statSync(filePath);
  const sizeBytes = stat.size;
  const start = Math.max(0, sizeBytes - MAX_READ_BYTES);
  const len = sizeBytes - start;
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, start);
    let text = buf.toString('utf8');
    if (start > 0) {
      const firstNewline = text.indexOf('\n');
      if (firstNewline !== -1) text = text.slice(firstNewline + 1);
    }
    return { text, sizeBytes, mtimeMs: stat.mtimeMs };
  } finally {
    fs.closeSync(fd);
  }
}

export function parsePlayerLog(
  logPath: string,
  activeMods: ModRecord[]
): ParsedLogResult {
  if (!logPath || !fs.existsSync(logPath)) {
    return {
      exists: false,
      path: logPath,
      sizeBytes: 0,
      mtimeMs: 0,
      entries: [],
      summary: { errors: 0, warnings: 0, uniqueEntries: 0 },
    };
  }

  const { text, sizeBytes, mtimeMs } = readTailUtf8(logPath);
  const lines = text.split(/\r?\n/);

  const matchers: Array<{
    packageIdLower: string;
    name: string;
    tokens: string[];
  }> = activeMods.map((mod) => {
    const tokens = [
      mod.packageIdLower,
      mod.name.toLowerCase(),
      ...mod.contentFootprint.assemblyNames.map((a) => a.replace(/\.dll$/i, '').toLowerCase()),
    ].filter((t) => t.length >= 4);
    if (mod.workshopId && mod.workshopId.length >= 6) {
      tokens.push(mod.workshopId);
    }
    return {
      packageIdLower: mod.packageIdLower,
      name: mod.name,
      tokens,
    };
  });

  const grouped = new Map<string, LogEntryItem>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    let level: 'error' | 'warning' | 'info' | null = null;
    if (
      /Exception:|Error |\[Error\]|XML error:|Could not resolve|Failed to find|TypeLoadException|MissingMethodException|NullReferenceException/i.test(
        line
      )
    ) {
      level = 'error';
    } else if (/^\[?Warning\]?|Could not execute post-long-event|Duplicate /i.test(line)) {
      level = 'warning';
    }

    if (!level) continue;

    const snippetLines = [line];
    let j = i + 1;
    while (
      j < lines.length &&
      snippetLines.length < 6 &&
      (/^\s+at\s+/.test(lines[j]) || /^\(Filename:/.test(lines[j]))
    ) {
      snippetLines.push(lines[j].trim());
      j++;
    }
    const rawSnippet = snippetLines.join('\n');
    const normKey = `${level}:${line.slice(0, 180)}`;

    const lowerBlock = rawSnippet.toLowerCase();
    const attributed: Array<{ packageIdLower: string; name: string }> = [];
    for (const m of matchers) {
      if (m.packageIdLower === CORE_ID) continue;
      if (m.tokens.some((tok) => lowerBlock.includes(tok))) {
        attributed.push({ packageIdLower: m.packageIdLower, name: m.name });
      }
    }

    const existing = grouped.get(normKey);
    if (existing) {
      existing.count += 1;
    } else {
      grouped.set(normKey, {
        id: `log-${grouped.size + 1}`,
        level,
        message: line,
        count: 1,
        attributedMods: attributed.slice(0, 5),
        rawSnippet,
      });
    }
  }

  const entries = [...grouped.values()].slice(0, 300);
  const errors = entries
    .filter((e) => e.level === 'error')
    .reduce((acc, e) => acc + e.count, 0);
  const warnings = entries
    .filter((e) => e.level === 'warning')
    .reduce((acc, e) => acc + e.count, 0);

  return {
    exists: true,
    path: logPath,
    sizeBytes,
    mtimeMs,
    entries,
    summary: {
      errors,
      warnings,
      uniqueEntries: entries.length,
    },
  };
}
