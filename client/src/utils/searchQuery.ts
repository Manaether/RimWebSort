import { CORE_ID } from '#shared';
import type {
  DiagnosticsResult,
  ModRecord,
  ModUserMeta,
  TextureScan,
} from '../types';

export type SearchComparator = '>' | '>=' | '<' | '<=' | '=';

export type UnknownDataSource =
  | 'texture'
  | 'orphan'
  | 'favorite'
  | 'locked'
  | 'pinned';

export type IdSetLike = ReadonlySet<string> | readonly string[];

export interface SearchParseError {
  token: string;
  operator?: string;
  message: string;
  start: number;
  end: number;
}

export type SourceFilterValue = 'official' | 'dlc' | 'core' | 'local' | 'workshop';

export type HasFeatureValue =
  | 'dll'
  | 'assemblies'
  | 'patches'
  | 'defs'
  | 'languages'
  | 'preview'
  | 'notes'
  | 'tags'
  | 'issues'
  | 'errors'
  | 'warnings'
  | 'upgrade'
  | 'replacement';

export type StatusFilterValue =
  | 'outdated'
  | 'compatible'
  | 'nvw_ok'
  | 'missing_version'
  | 'issues'
  | 'error'
  | 'errors'
  | 'warning'
  | 'warnings'
  | 'replacement'
  | 'upgrade'
  | 'duplicate'
  | 'active'
  | 'inactive'
  | 'missing';

export type TextureFilterValue = 'unoptimized' | 'optimized' | 'managed';

export type IsFilterValue =
  | 'active'
  | 'inactive'
  | 'official'
  | 'local'
  | 'workshop'
  | 'outdated'
  | 'orphan'
  | 'favorite'
  | 'locked'
  | 'pinned';

interface BaseTerm {
  negated: boolean;
  raw: string;
  start: number;
  end: number;
}

export type SearchTerm =
  | (BaseTerm & { kind: 'text'; value: string; quoted: boolean })
  | (BaseTerm & { kind: 'author'; value: string })
  | (BaseTerm & { kind: 'source'; value: SourceFilterValue })
  | (BaseTerm & { kind: 'tag'; value: string })
  | (BaseTerm & { kind: 'name'; value: string })
  | (BaseTerm & { kind: 'id'; value: string })
  | (BaseTerm & { kind: 'workshopid'; value: string })
  | (BaseTerm & { kind: 'version'; value: string })
  | (BaseTerm & { kind: 'size'; comparator: SearchComparator; bytes: number })
  | (BaseTerm & {
      kind: 'updated';
      mode: 'age';
      comparator: '<' | '<=' | '>' | '>=';
      ageMs: number;
    })
  | (BaseTerm & {
      kind: 'updated';
      mode: 'date';
      comparator: SearchComparator;
      dayStartMs: number;
      dayEndMs: number;
    })
  | (BaseTerm & { kind: 'has'; feature: HasFeatureValue })
  | (BaseTerm & { kind: 'depends'; value: string })
  | (BaseTerm & {
      kind: 'requiredby';
      mode: 'count';
      comparator: SearchComparator;
      count: number;
    })
  | (BaseTerm & { kind: 'requiredby'; mode: 'mod'; value: string })
  | (BaseTerm & { kind: 'status'; value: StatusFilterValue })
  | (BaseTerm & { kind: 'texture'; value: TextureFilterValue })
  | (BaseTerm & { kind: 'is'; value: IsFilterValue });

export interface ParsedSearchQuery {
  raw: string;
  terms: SearchTerm[];
  errors: SearchParseError[];
  referencedDataSources: UnknownDataSource[];
}

export interface SearchMatchContext {
  catalogById: Record<string, ModRecord>;
  modMeta: Record<string, ModUserMeta>;
  diagnostics: DiagnosticsResult | null;
  activeSet: ReadonlySet<string>;
  nowMs?: number;
  textureScansByModKey?: Record<string, TextureScan>;
  orphanIds?: IdSetLike;
  favoriteIds?: IdSetLike;
  lockedIds?: IdSetLike;
  pinnedIds?: IdSetLike;
}

const SOURCE_VALUES = new Set<SourceFilterValue>([
  'official',
  'dlc',
  'core',
  'local',
  'workshop',
]);

const HAS_VALUES = new Set<HasFeatureValue>([
  'dll',
  'assemblies',
  'patches',
  'defs',
  'languages',
  'preview',
  'notes',
  'tags',
  'issues',
  'errors',
  'warnings',
  'upgrade',
  'replacement',
]);

const STATUS_VALUES = new Set<StatusFilterValue>([
  'outdated',
  'compatible',
  'nvw_ok',
  'missing_version',
  'issues',
  'error',
  'errors',
  'warning',
  'warnings',
  'replacement',
  'upgrade',
  'duplicate',
  'active',
  'inactive',
  'missing',
]);

const TEXTURE_VALUES = new Set<TextureFilterValue>([
  'unoptimized',
  'optimized',
  'managed',
]);

const IS_VALUES = new Set<IsFilterValue>([
  'active',
  'inactive',
  'official',
  'local',
  'workshop',
  'outdated',
  'orphan',
  'favorite',
  'locked',
  'pinned',
]);

const SIZE_UNIT_BYTES: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 * 1024,
  gb: 1024 * 1024 * 1024,
};

const DURATION_UNIT_MS: Record<string, number> = {
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
  m: 30 * 24 * 60 * 60 * 1000,
  y: 365 * 24 * 60 * 60 * 1000,
};

const OPERATOR_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;

const SUPPORTED_OPERATORS = [
  'author',
  'source',
  'tag',
  'name',
  'id',
  'packageid',
  'workshopid',
  'ws',
  'version',
  'ver',
  'size',
  'updated',
  'has',
  'depends',
  'dep',
  'requiredby',
  'dependents',
  'status',
  'texture',
  'is',
] as const;

interface RawToken {
  raw: string;
  start: number;
  end: number;
  negated: boolean;
  operator?: string;
  value: string;
  quotedValue: boolean;
  unclosedQuote: boolean;
}

function tokenizeSearch(input: string): RawToken[] {
  const tokens: RawToken[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    while (i < len && /\s/.test(input[i])) i++;
    if (i >= len) break;

    const start = i;
    let negated = false;
    let quoteChar: '"' | "'" | null = null;
    let unclosedQuote = false;
    let operator: string | undefined;
    let value = '';
    let quotedValue = false;
    let sawQuoteInPrefix = false;
    let prefixBuffer = '';

    // Leading `-` followed by non-whitespace starts a negated term; a standalone `-` is literal text.
    if (input[i] === '-' && i + 1 < len && !/\s/.test(input[i + 1])) {
      negated = true;
      i++;
    }

    while (i < len) {
      const ch = input[i];
      if (!quoteChar) {
        if (/\s/.test(ch)) break;
        if (ch === '"' || ch === "'") {
          quoteChar = ch;
          if (operator !== undefined || (prefixBuffer === '' && value === '')) {
            quotedValue = true;
          }
          sawQuoteInPrefix = true;
          i++;
          continue;
        }
        if (
          ch === ':' &&
          operator === undefined &&
          !sawQuoteInPrefix &&
          OPERATOR_NAME_PATTERN.test(prefixBuffer)
        ) {
          operator = prefixBuffer.toLowerCase();
          value = '';
          i++;
          continue;
        }
        if (operator === undefined) {
          prefixBuffer += ch;
        }
        value += ch;
        i++;
      } else {
        if (
          ch === '\\' &&
          i + 1 < len &&
          (input[i + 1] === quoteChar || input[i + 1] === '\\')
        ) {
          value += input[i + 1];
          i += 2;
          continue;
        }
        if (ch === quoteChar) {
          quoteChar = null;
          i++;
          continue;
        }
        value += ch;
        i++;
      }
    }

    if (quoteChar !== null) {
      unclosedQuote = true;
    }

    tokens.push({
      raw: input.slice(start, i),
      start,
      end: i,
      negated,
      operator,
      value,
      quotedValue,
      unclosedQuote,
    });
  }

  return tokens;
}

function compareNumbers(
  actual: number,
  comparator: SearchComparator,
  target: number
): boolean {
  switch (comparator) {
    case '>':
      return actual > target;
    case '>=':
      return actual >= target;
    case '<':
      return actual < target;
    case '<=':
      return actual <= target;
    case '=':
      return actual === target;
  }
}

function parseSizeTerm(
  token: RawToken,
  errors: SearchParseError[]
): SearchTerm | null {
  const trimmed = token.value.trim();
  const match = /^(>=|<=|>|<|=)?\s*(\d+(?:\.\d+)?)\s*([a-zA-Z]*)$/.exec(trimmed);
  if (!match) {
    errors.push({
      token: token.raw,
      operator: 'size',
      message: `Invalid size filter "${token.value}". Expected e.g. size:>100MB, size:<=500KB, or size:=0B.`,
      start: token.start,
      end: token.end,
    });
    return null;
  }

  const comparator = (match[1] || '=') as SearchComparator;
  const amount = Number(match[2]);
  const unitKey = (match[3] || 'b').toLowerCase();
  const multiplier = SIZE_UNIT_BYTES[unitKey];

  if (!Number.isFinite(amount) || !multiplier) {
    errors.push({
      token: token.raw,
      operator: 'size',
      message: `Invalid size unit "${match[3]}" in "${token.raw}". Use B, KB, MB, or GB.`,
      start: token.start,
      end: token.end,
    });
    return null;
  }

  return {
    kind: 'size',
    comparator,
    bytes: amount * multiplier,
    negated: token.negated,
    raw: token.raw,
    start: token.start,
    end: token.end,
  };
}

function parseUpdatedTerm(
  token: RawToken,
  errors: SearchParseError[]
): SearchTerm | null {
  const trimmed = token.value.trim();

  // ISO date form: [>|>=|<|<=|=]?YYYY-MM-DD
  const dateMatch = /^(>=|<=|>|<|=)?\s*(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateMatch) {
    const comparator = (dateMatch[1] || '=') as SearchComparator;
    const year = Number(dateMatch[2]);
    const month = Number(dateMatch[3]);
    const day = Number(dateMatch[4]);
    const probe = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
    if (
      probe.getUTCFullYear() !== year ||
      probe.getUTCMonth() !== month - 1 ||
      probe.getUTCDate() !== day
    ) {
      errors.push({
        token: token.raw,
        operator: 'updated',
        message: `Invalid calendar date "${dateMatch[2]}-${dateMatch[3]}-${dateMatch[4]}" in "${token.raw}".`,
        start: token.start,
        end: token.end,
      });
      return null;
    }

    const dayStartMs = probe.getTime();
    const dayEndMs = Date.UTC(year, month - 1, day, 23, 59, 59, 999);
    return {
      kind: 'updated',
      mode: 'date',
      comparator,
      dayStartMs,
      dayEndMs,
      negated: token.negated,
      raw: token.raw,
      start: token.start,
      end: token.end,
    };
  }

  // Relative age form: [>|>=|<|<=]?<num><h|d|w|m|y>
  const ageMatch = /^([^\d\s]*)\s*(\d+(?:\.\d+)?)\s*([a-zA-Z]+)$/.exec(trimmed);
  if (!ageMatch) {
    errors.push({
      token: token.raw,
      operator: 'updated',
      message: `Invalid updated filter "${token.value}". Use e.g. updated:<7d, updated:>30d, or updated:>2025-01-01.`,
      start: token.start,
      end: token.end,
    });
    return null;
  }

  const rawComparator = ageMatch[1];
  if (
    rawComparator !== '' &&
    rawComparator !== '>' &&
    rawComparator !== '>=' &&
    rawComparator !== '<' &&
    rawComparator !== '<='
  ) {
    errors.push({
      token: token.raw,
      operator: 'updated',
      message: `Invalid comparator "${rawComparator}" for updated duration. Use >, >=, <, or <=.`,
      start: token.start,
      end: token.end,
    });
    return null;
  }

  const amount = Number(ageMatch[2]);
  const unitMs = DURATION_UNIT_MS[ageMatch[3].toLowerCase()];
  if (!Number.isFinite(amount) || !unitMs) {
    errors.push({
      token: token.raw,
      operator: 'updated',
      message: `Invalid duration unit "${ageMatch[3]}" in "${token.raw}". Use h, d, w, m, or y.`,
      start: token.start,
      end: token.end,
    });
    return null;
  }

  return {
    kind: 'updated',
    mode: 'age',
    comparator: (rawComparator || '<=') as '<' | '<=' | '>' | '>=',
    ageMs: amount * unitMs,
    negated: token.negated,
    raw: token.raw,
    start: token.start,
    end: token.end,
  };
}

function parseRequiredByTerm(
  token: RawToken,
  errors: SearchParseError[]
): SearchTerm | null {
  const trimmed = token.value.trim();
  const startsWithComparatorLike = /^[><=!~]/.test(trimmed);

  if (startsWithComparatorLike) {
    const match = /^(>=|<=|>|<|=)\s*(\d+)$/.exec(trimmed);
    if (!match) {
      errors.push({
        token: token.raw,
        operator: 'requiredby',
        message: `Invalid requiredby comparison "${token.value}". Use e.g. requiredby:>10, requiredby:=0, or requiredby:harmony.`,
        start: token.start,
        end: token.end,
      });
      return null;
    }
    return {
      kind: 'requiredby',
      mode: 'count',
      comparator: match[1] as SearchComparator,
      count: Number(match[2]),
      negated: token.negated,
      raw: token.raw,
      start: token.start,
      end: token.end,
    };
  }

  if (/^\d+$/.test(trimmed)) {
    return {
      kind: 'requiredby',
      mode: 'count',
      comparator: '=',
      count: Number(trimmed),
      negated: token.negated,
      raw: token.raw,
      start: token.start,
      end: token.end,
    };
  }

  return {
    kind: 'requiredby',
    mode: 'mod',
    value: trimmed.toLowerCase(),
    negated: token.negated,
    raw: token.raw,
    start: token.start,
    end: token.end,
  };
}

export function parseSearchQuery(input: string): ParsedSearchQuery {
  const tokens = tokenizeSearch(input);
  const terms: SearchTerm[] = [];
  const errors: SearchParseError[] = [];
  const referencedSources = new Set<UnknownDataSource>();

  for (const token of tokens) {
    if (token.unclosedQuote) {
      errors.push({
        token: token.raw,
        operator: token.operator,
        message: `Unclosed quote in "${token.raw}".`,
        start: token.start,
        end: token.end,
      });
      continue;
    }

    if (!token.operator) {
      const value = token.value.trim();
      if (!value) continue;
      terms.push({
        kind: 'text',
        value: value.toLowerCase(),
        quoted: token.quotedValue,
        negated: token.negated,
        raw: token.raw,
        start: token.start,
        end: token.end,
      });
      continue;
    }

    const op = token.operator;
    const rawValue = token.value.trim();

    if (rawValue === '') {
      errors.push({
        token: token.raw,
        operator: op,
        message: `Missing value for "${op}:".`,
        start: token.start,
        end: token.end,
      });
      continue;
    }

    const lowerValue = rawValue.toLowerCase();
    const base: BaseTerm = {
      negated: token.negated,
      raw: token.raw,
      start: token.start,
      end: token.end,
    };

    switch (op) {
      case 'author':
        terms.push({ ...base, kind: 'author', value: lowerValue });
        break;
      case 'source':
        if (!SOURCE_VALUES.has(lowerValue as SourceFilterValue)) {
          errors.push({
            token: token.raw,
            operator: op,
            message: `Invalid source "${rawValue}". Expected official, dlc, core, local, or workshop.`,
            start: token.start,
            end: token.end,
          });
          break;
        }
        terms.push({
          ...base,
          kind: 'source',
          value: lowerValue as SourceFilterValue,
        });
        break;
      case 'tag':
        terms.push({ ...base, kind: 'tag', value: lowerValue });
        break;
      case 'name':
        terms.push({ ...base, kind: 'name', value: lowerValue });
        break;
      case 'id':
      case 'packageid':
        terms.push({ ...base, kind: 'id', value: lowerValue });
        break;
      case 'workshopid':
      case 'ws':
        terms.push({ ...base, kind: 'workshopid', value: lowerValue });
        break;
      case 'version':
      case 'ver':
        terms.push({ ...base, kind: 'version', value: lowerValue });
        break;
      case 'size': {
        const parsedSize = parseSizeTerm(token, errors);
        if (parsedSize) terms.push(parsedSize);
        break;
      }
      case 'updated': {
        const parsedUpdated = parseUpdatedTerm(token, errors);
        if (parsedUpdated) terms.push(parsedUpdated);
        break;
      }
      case 'has':
        if (!HAS_VALUES.has(lowerValue as HasFeatureValue)) {
          errors.push({
            token: token.raw,
            operator: op,
            message: `Unknown "has:${rawValue}" check. Use dll, assemblies, patches, defs, languages, preview, notes, tags, issues, errors, warnings, upgrade, or replacement.`,
            start: token.start,
            end: token.end,
          });
          break;
        }
        terms.push({
          ...base,
          kind: 'has',
          feature: lowerValue as HasFeatureValue,
        });
        break;
      case 'depends':
      case 'dep':
        terms.push({ ...base, kind: 'depends', value: lowerValue });
        break;
      case 'requiredby':
      case 'dependents': {
        const parsedReq = parseRequiredByTerm(token, errors);
        if (parsedReq) terms.push(parsedReq);
        break;
      }
      case 'status':
        if (!STATUS_VALUES.has(lowerValue as StatusFilterValue)) {
          errors.push({
            token: token.raw,
            operator: op,
            message: `Invalid status "${rawValue}". Expected outdated, compatible, nvw_ok, missing_version, issues, errors, warnings, upgrade, duplicate, active, inactive, or missing.`,
            start: token.start,
            end: token.end,
          });
          break;
        }
        terms.push({
          ...base,
          kind: 'status',
          value: lowerValue as StatusFilterValue,
        });
        break;
      case 'texture':
        if (!TEXTURE_VALUES.has(lowerValue as TextureFilterValue)) {
          errors.push({
            token: token.raw,
            operator: op,
            message: `Invalid texture filter "${rawValue}". Expected unoptimized, optimized, or managed.`,
            start: token.start,
            end: token.end,
          });
          break;
        }
        referencedSources.add('texture');
        terms.push({
          ...base,
          kind: 'texture',
          value: lowerValue as TextureFilterValue,
        });
        break;
      case 'is':
        if (!IS_VALUES.has(lowerValue as IsFilterValue)) {
          errors.push({
            token: token.raw,
            operator: op,
            message: `Invalid "is:${rawValue}" flag. Expected active, inactive, official, local, workshop, outdated, orphan, favorite, locked, or pinned.`,
            start: token.start,
            end: token.end,
          });
          break;
        }
        if (
          lowerValue === 'orphan' ||
          lowerValue === 'favorite' ||
          lowerValue === 'locked' ||
          lowerValue === 'pinned'
        ) {
          referencedSources.add(lowerValue);
        }
        terms.push({
          ...base,
          kind: 'is',
          value: lowerValue as IsFilterValue,
        });
        break;
      default:
        errors.push({
          token: token.raw,
          operator: op,
          message: `Unknown operator "${op}:". Supported: ${SUPPORTED_OPERATORS.join(', ')}.`,
          start: token.start,
          end: token.end,
        });
        break;
    }
  }

  return {
    raw: input,
    terms,
    errors,
    referencedDataSources: [...referencedSources],
  };
}

export function getMissingSearchDataSources(
  parsed: ParsedSearchQuery,
  ctx: Pick<
    SearchMatchContext,
    'textureScansByModKey' | 'orphanIds' | 'favoriteIds' | 'lockedIds' | 'pinnedIds'
  >
): UnknownDataSource[] {
  const missing: UnknownDataSource[] = [];
  for (const src of parsed.referencedDataSources) {
    if (src === 'texture' && ctx.textureScansByModKey === undefined) {
      missing.push(src);
    } else if (src === 'orphan' && ctx.orphanIds === undefined) {
      missing.push(src);
    } else if (src === 'favorite' && ctx.favoriteIds === undefined) {
      missing.push(src);
    } else if (src === 'locked' && ctx.lockedIds === undefined) {
      missing.push(src);
    } else if (src === 'pinned' && ctx.pinnedIds === undefined) {
      missing.push(src);
    }
  }
  return missing;
}

function idSetContains(setLike: IdSetLike, idLower: string): boolean {
  if (Array.isArray(setLike)) {
    return setLike.some((id) => id.toLowerCase() === idLower);
  }
  const set = setLike as ReadonlySet<string>;
  return set.has(idLower);
}

type TermEval = boolean | 'unknown';

function evaluateTerm(
  idLower: string,
  mod: ModRecord | undefined,
  term: SearchTerm,
  ctx: SearchMatchContext,
  nowMs: number
): TermEval {
  const meta = ctx.modMeta[idLower];
  const tags = meta?.tags || [];
  const notes = meta?.notes || '';
  const issues = ctx.diagnostics?.issuesByMod[idLower] || [];

  switch (term.kind) {
    case 'text': {
      const hay = mod
        ? [
            mod.name,
            mod.packageId,
            mod.authors.join(' '),
            mod.workshopId || '',
            notes,
            tags.join(' '),
          ]
            .join(' ')
            .toLowerCase()
        : [idLower, notes, tags.join(' ')].join(' ').toLowerCase();
      return hay.includes(term.value);
    }

    case 'author':
      if (!mod) return false;
      return mod.authors.some((a) => a.toLowerCase().includes(term.value));

    case 'source':
      if (!mod) return false;
      if (term.value === 'core') return mod.packageIdLower === CORE_ID;
      if (term.value === 'dlc') {
        return mod.source === 'official' && mod.packageIdLower !== CORE_ID;
      }
      return mod.source === term.value;

    case 'tag':
      return tags.some((t) => t.toLowerCase().includes(term.value));

    case 'name':
      if (!mod) return false;
      return mod.name.toLowerCase().includes(term.value);

    case 'id':
      return (mod?.packageIdLower ?? idLower).includes(term.value);

    case 'workshopid':
      if (!mod?.workshopId) return false;
      return mod.workshopId.toLowerCase().includes(term.value);

    case 'version':
      if (!mod) return false;
      return mod.supportedVersions.some((v) =>
        v.toLowerCase().includes(term.value)
      );

    case 'size':
      if (!mod) return false;
      return compareNumbers(mod.sizeBytes, term.comparator, term.bytes);

    case 'updated': {
      if (!mod) return false;
      if (term.mode === 'age') {
        const ageMs = nowMs - mod.mtimeMs;
        return compareNumbers(ageMs, term.comparator, term.ageMs);
      }
      switch (term.comparator) {
        case '>':
          return mod.mtimeMs > term.dayEndMs;
        case '>=':
          return mod.mtimeMs >= term.dayStartMs;
        case '<':
          return mod.mtimeMs < term.dayStartMs;
        case '<=':
          return mod.mtimeMs <= term.dayEndMs;
        case '=':
          return mod.mtimeMs >= term.dayStartMs && mod.mtimeMs <= term.dayEndMs;
      }
      return false;
    }

    case 'has':
      switch (term.feature) {
        case 'dll':
        case 'assemblies':
          return Boolean(mod?.contentFootprint.hasAssemblies);
        case 'patches':
          return Boolean(mod?.contentFootprint.hasPatches);
        case 'defs':
          return Boolean(mod?.contentFootprint.hasDefs);
        case 'languages':
          return Boolean(mod?.contentFootprint.hasLanguages);
        case 'preview':
          return Boolean(mod?.hasPreview);
        case 'notes':
          return notes.trim().length > 0;
        case 'tags':
          return tags.length > 0;
        case 'issues':
          return issues.length > 0;
        case 'errors':
          return issues.some((i) => i.severity === 'error');
        case 'warnings':
          return issues.some((i) => i.severity === 'warning');
        case 'upgrade':
        case 'replacement':
          return Boolean(ctx.diagnostics?.replacementsByMod[idLower]);
      }
      return false;

    case 'depends':
      if (!mod) return false;
      return mod.dependencies.some((dep) => {
        const catalogName = ctx.catalogById[dep.packageIdLower]?.name || '';
        return (
          dep.packageIdLower.includes(term.value) ||
          (dep.displayName || '').toLowerCase().includes(term.value) ||
          catalogName.toLowerCase().includes(term.value)
        );
      });

    case 'requiredby': {
      const dependents = ctx.diagnostics?.dependentsByMod[idLower] || [];
      if (term.mode === 'count') {
        return compareNumbers(dependents.length, term.comparator, term.count);
      }
      return dependents.some((depId) => {
        const depLower = depId.toLowerCase();
        const catalogName = ctx.catalogById[depLower]?.name || '';
        return (
          depLower.includes(term.value) ||
          catalogName.toLowerCase().includes(term.value)
        );
      });
    }

    case 'status':
      switch (term.value) {
        case 'outdated':
        case 'compatible':
        case 'nvw_ok':
        case 'missing_version':
          return ctx.diagnostics?.versionStatusByMod[idLower] === term.value;
        case 'issues':
          return issues.length > 0;
        case 'error':
        case 'errors':
          return issues.some((i) => i.severity === 'error');
        case 'warning':
        case 'warnings':
          return issues.some((i) => i.severity === 'warning');
        case 'replacement':
        case 'upgrade':
          return Boolean(ctx.diagnostics?.replacementsByMod[idLower]);
        case 'duplicate':
          return (
            Boolean(mod?.duplicatePaths && mod.duplicatePaths.length > 1) ||
            issues.some((i) => i.category === 'duplicate')
          );
        case 'active':
          return ctx.activeSet.has(idLower);
        case 'inactive':
          return !ctx.activeSet.has(idLower) && Boolean(mod);
        case 'missing':
          return !mod;
      }
      return false;

    case 'texture': {
      if (!ctx.textureScansByModKey || !mod) return 'unknown';
      const scan = ctx.textureScansByModKey[mod.modKey];
      if (!scan || scan.error) return 'unknown';
      if (term.value === 'unoptimized') return scan.pending > 0;
      if (term.value === 'optimized') return scan.pending === 0 && scan.existing > 0;
      return scan.managed > 0;
    }

    case 'is':
      switch (term.value) {
        case 'active':
          return ctx.activeSet.has(idLower);
        case 'inactive':
          return !ctx.activeSet.has(idLower) && Boolean(mod);
        case 'official':
        case 'local':
        case 'workshop':
          return mod?.source === term.value;
        case 'outdated':
          return ctx.diagnostics?.versionStatusByMod[idLower] === 'outdated';
        case 'orphan':
          return ctx.orphanIds === undefined
            ? 'unknown'
            : idSetContains(ctx.orphanIds, idLower);
        case 'favorite':
          return ctx.favoriteIds === undefined
            ? 'unknown'
            : idSetContains(ctx.favoriteIds, idLower);
        case 'locked':
          return ctx.lockedIds === undefined
            ? 'unknown'
            : idSetContains(ctx.lockedIds, idLower);
        case 'pinned':
          return ctx.pinnedIds === undefined
            ? 'unknown'
            : idSetContains(ctx.pinnedIds, idLower);
      }
      return false;
  }
}

export function matchesSearchQuery(
  idLower: string,
  parsed: ParsedSearchQuery,
  ctx: SearchMatchContext
): boolean {
  if (parsed.terms.length === 0) return true;
  const normalizedId = idLower.toLowerCase();
  const mod = ctx.catalogById[normalizedId];
  const nowMs = ctx.nowMs ?? Date.now();

  for (const term of parsed.terms) {
    const result = evaluateTerm(normalizedId, mod, term, ctx, nowMs);
    if (result === 'unknown') {
      // Missing/unknown data never matches positive or negated filters.
      return false;
    }
    const matched = term.negated ? !result : result;
    if (!matched) return false;
  }

  return true;
}

export function removeSearchTermFromQuery(
  input: string,
  term: Pick<SearchTerm, 'start' | 'end'>
): string {
  const before = input.slice(0, term.start);
  const after = input.slice(term.end);
  return `${before} ${after}`.replace(/\s+/g, ' ').trim();
}

export function appendSearchSnippet(input: string, snippet: string): string {
  const trimmed = input.trim();
  if (!trimmed) return snippet;
  return `${trimmed} ${snippet}`;
}

export const SEARCH_SYNTAX_EXAMPLES: Array<{ query: string; description: string }> = [
  { query: 'author:oskar source:workshop', description: 'Workshop mods by Oskar' },
  { query: 'size:>100MB updated:<7d', description: 'Large mods updated in the last 7 days' },
  { query: 'has:dll has:patches', description: 'Mods with both C# assemblies and XML patches' },
  { query: 'depends:harmony', description: 'Mods that require Harmony' },
  { query: 'requiredby:>10', description: 'Framework/library mods with >10 dependents' },
  { query: 'status:outdated -tag:medieval', description: 'Outdated mods excluding #medieval' },
  { query: 'texture:unoptimized', description: 'Mods with unoptimized PNG textures (when scanned)' },
  { query: 'is:orphan', description: 'Potentially unused dependencies (when tracked)' },
];

export const UNKNOWN_DATA_SOURCE_LABELS: Record<UnknownDataSource, string> = {
  texture: 'texture scan data (texture:*)',
  orphan: 'orphan dependency data (is:orphan)',
  favorite: 'favorites data (is:favorite)',
  locked: 'lock state data (is:locked)',
  pinned: 'pin state data (is:pinned)',
};
