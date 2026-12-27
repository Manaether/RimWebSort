import { execFile } from 'node:child_process';
import path from 'node:path';
import { parseGitHubRepoSlug } from '#shared';
import { readJsonSafe } from '../config.js';
import { safeName } from '../security/filesystem.js';

const COMMIT = /^[a-f0-9]{40}$/;
const MIB = 1024 ** 2;

interface GitHubRequest {
  endpoint: string;
  limit: number;
  file?: boolean;
}

function isAllowed(dataDir: string, slug: string, branch: string): boolean {
  const entries = readJsonSafe<unknown>(path.join(dataDir, 'github-cli-sources.json'), null);
  return Array.isArray(entries) && entries.some((entry) => {
    if (typeof entry !== 'string') return false;
    const separator = entry.indexOf('@');
    return separator > 0 && entry.slice(0, separator).toLowerCase() === slug.toLowerCase()
      && entry.slice(separator + 1) === branch;
  });
}

function getRequest(url: string, slug: string, branch: string): GitHubRequest | undefined {
  if (/[\x00-\x20\x7f]/.test(url)) return undefined;
  const api = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/(.+)$/.exec(url);
  const repoEndpoint = `repos/${slug}`;
  if (api?.[1].toLowerCase() === slug.toLowerCase()) {
    const commit = `commits/${encodeURIComponent(branch)}`;
    if (api[2] === commit) return { endpoint: `${repoEndpoint}/${commit}`, limit: 4 * MIB };
    if (/^git\/trees\/[a-f0-9]{40}\?recursive=1$/.test(api[2])) {
      return { endpoint: `${repoEndpoint}/${api[2]}`, limit: 8 * MIB };
    }
    return undefined;
  }

  const raw = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/.exec(url);
  if (raw?.[1].toLowerCase() !== slug.toLowerCase() || !COMMIT.test(raw[2])) return undefined;
  const segments = raw[3].split('/');
  try {
    if (segments.some((segment) => {
      const name = decodeURIComponent(segment);
      return !safeName(name) || name.startsWith('.') || encodeURIComponent(name) !== segment;
    })) return undefined;
  } catch {
    return undefined;
  }
  return {
    endpoint: `${repoEndpoint}/contents/${segments.join('/')}?ref=${raw[2]}`,
    limit: 2 * MIB,
    file: true,
  };
}

export function privateGithubFetch(dataDir: string, slug: string, branch: string, fetchFn: typeof fetch): typeof fetch {
  const parsed = parseGitHubRepoSlug(slug);
  if (parsed?.slug !== slug || !branch || /[^A-Za-z0-9._/-]/.test(branch) || branch === '.' || branch === '..'
      || !isAllowed(dataDir, slug, branch)) return fetchFn;

  return async (input, init) => {
    const request = typeof input === 'string' && getRequest(input, slug, branch);
    if (!request || (init?.method !== undefined && init.method !== 'GET') || init?.body != null) {
      throw new Error('Unsupported request for an authenticated GitHub source.');
    }

    const read = (endpoint: string, maxBuffer: number) =>
      new Promise<Buffer>((resolve, reject) => {
        const args = ['api', '--hostname', 'github.com', '--method', 'GET', endpoint];
        execFile('gh', args, {
          encoding: 'buffer',
          maxBuffer,
          timeout: 20_000,
          signal: init?.signal ?? undefined,
          windowsHide: true,
          env: { ...process.env, GH_PROMPT_DISABLED: '1', GH_PAGER: 'cat', GH_DEBUG: '' },
        }, (error, output) => {
          if (error) reject(error);
          else resolve(output);
        });
      });
    try {
      let stdout = await read(request.endpoint, request.limit);
      if (request.file) {
        // gh can transcode raw stdout on Windows. Keep binary data in GitHub's base64 envelope.
        const file = JSON.parse(stdout.toString('utf8'));
        if (file.type !== 'file' || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > 32 * MIB)
          throw new Error('Invalid file size or type.');
        let payload = file;
        if (file.encoding === 'none' && typeof file.sha === 'string' && COMMIT.test(file.sha)) {
          // Larger files only include a blob reference in the Contents response.
          payload = JSON.parse((await read('repos/' + slug + '/git/blobs/' + file.sha, 46 * MIB)).toString('utf8'));
          if (payload.sha !== file.sha) throw new Error('Unexpected blob.');
        }
        if (payload.encoding !== 'base64' || typeof payload.content !== 'string') throw new Error('Invalid file encoding.');
        stdout = Buffer.from(payload.content, 'base64');
        if (stdout.length !== file.size) throw new Error('Incomplete file.');
      }
      return new Response(new Uint8Array(stdout), { headers: { 'content-length': String(stdout.length) } });
    } catch {
      throw new Error('GitHub CLI could not read the configured source. Check GitHub CLI access and try again.');
    }
  };
}
