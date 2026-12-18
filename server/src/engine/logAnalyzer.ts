import { CORE_ID } from '#shared';
import fs from 'node:fs';
import path from 'node:path';
import type { LogEntryItem, ModRecord, ParsedLogResult } from '../types.js';

const MAX_READ_BYTES = 4 * 1024 * 1024;
const KNOWN_LOG_FILENAMES = ['Player.log', 'latest.log', 'latest'] as const;

export interface LogResolveOptions {
  configPath?: string;
  launchArgs?: string;
}

function statSafe(targetPath: string): fs.Stats | null {
  try {
    return fs.statSync(targetPath);
  } catch {
    return null;
  }
}

function isFile(targetPath: string): boolean {
  return Boolean(targetPath && statSafe(targetPath)?.isFile());
}

function isDir(targetPath: string): boolean {
  return Boolean(targetPath && statSafe(targetPath)?.isDirectory());
}

function findNewestExistingFile(candidates: string[]): string | undefined {
  let bestPath: string | undefined;
  let bestMtime = -Infinity;
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    const stat = statSafe(candidate);
    if (stat?.isFile() && stat.mtimeMs >= bestMtime) {
      bestMtime = stat.mtimeMs;
      bestPath = candidate;
    }
  }
  return bestPath;
}

function findBestLogInDir(dir: string): string | undefined {
  if (!isDir(dir)) return undefined;
  const known = findNewestExistingFile(KNOWN_LOG_FILENAMES.map((name) => path.join(dir, name)));
  if (known) return known;

  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const logFiles = entries
      .filter((entry) => entry.isFile() && /\.log$/i.test(entry.name))
      .map((entry) => path.join(dir, entry.name));
    const nonPrev = logFiles.filter((filePath) => !/-prev\.log$/i.test(path.basename(filePath)));
    return findNewestExistingFile(nonPrev.length > 0 ? nonPrev : logFiles);
  } catch {
    return undefined;
  }
}

function extractLogFileArg(launchArgs?: string): string | undefined {
  if (!launchArgs) return undefined;
  const match = /(?:^|\s)-logfile(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))/i.exec(launchArgs);
  const value = match?.[1] || match?.[2] || match?.[3];
  return value?.trim() || undefined;
}

export function resolvePlayerLogPath(configuredPath: string, options?: LogResolveOptions): string {
  const trimmed = configuredPath.trim();
  if (trimmed && isFile(trimmed)) return trimmed;
  if (trimmed && isDir(trimmed)) {
    return findBestLogInDir(trimmed) ?? trimmed;
  }

  const argLog = extractLogFileArg(options?.launchArgs);
  if (argLog) {
    if (isFile(argLog)) return argLog;
    if (isDir(argLog)) {
      const fromArgDir = findBestLogInDir(argLog);
      if (fromArgDir) return fromArgDir;
    }
  }

  const baseDirs: string[] = [];
  const addBaseDir = (dir: string) => {
    if (dir && dir !== '.' && !baseDirs.includes(dir)) baseDirs.push(dir);
  };

  if (trimmed) {
    const parent = path.dirname(trimmed);
    addBaseDir(parent);
    if (path.basename(parent).toLowerCase() === 'logs') {
      addBaseDir(path.dirname(parent));
    }
  }
  if (options?.configPath?.trim()) {
    addBaseDir(path.dirname(path.dirname(options.configPath.trim())));
  }

  const knownCandidates: string[] = [];
  for (const base of baseDirs) {
    for (const name of KNOWN_LOG_FILENAMES) {
      knownCandidates.push(path.join(base, 'Logs', name));
    }
    for (const name of KNOWN_LOG_FILENAMES) {
      knownCandidates.push(path.join(base, name));
    }
  }

  const newestKnown = findNewestExistingFile(knownCandidates);
  if (newestKnown) return newestKnown;

  const fallbackFromDirs: string[] = [];
  for (const base of baseDirs) {
    const logsSub = findBestLogInDir(path.join(base, 'Logs'));
    if (logsSub) fallbackFromDirs.push(logsSub);
    const rootSub = findBestLogInDir(base);
    if (rootSub) fallbackFromDirs.push(rootSub);
  }
  const newestFallback = findNewestExistingFile(fallbackFromDirs);
  if (newestFallback) return newestFallback;

  return trimmed || configuredPath;
}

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
  activeMods: ModRecord[],
  options?: LogResolveOptions
): ParsedLogResult {
  const resolvedPath = resolvePlayerLogPath(logPath, options);
  if (!resolvedPath || !isFile(resolvedPath)) {
    return {
      exists: false,
      path: resolvedPath,
      sizeBytes: 0,
      mtimeMs: 0,
      entries: [],
      summary: { errors: 0, warnings: 0, uniqueEntries: 0 },
    };
  }

  const { text, sizeBytes, mtimeMs } = readTailUtf8(resolvedPath);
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
    path: resolvedPath,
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
