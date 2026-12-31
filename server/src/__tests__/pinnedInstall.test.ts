import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installMpCompatFixes, MPCOMPAT_META_FILE } from '../services/mpCompatRepo.js';

const commit = 'a'.repeat(40);
const folderName = 'MPCompat_Example';
const packageId = 'example.compat';
const aboutXml = (id: string) => `<ModMetaData><name>Example</name><packageId>${id}</packageId></ModMetaData>`;
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function fixture(files: Record<string, string>, folder = folderName) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rws-pinned-'));
  tempDirs.push(root);
  const localModsPath = path.join(root, 'mods');
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(localModsPath);
  fs.mkdirSync(dataDir);
  const cache = path.join(dataDir, 'mpcompat-commits.json');
  fs.writeFileSync(cache, '{"version":2,"repos":{}}\n');
  const requests: string[] = [];
  const fetchFn: typeof fetch = async input => {
    const url = input instanceof Request ? input.url : String(input);
    requests.push(url);
    if (url === `https://api.github.com/repos/example/mods/git/trees/${commit}?recursive=1`) {
      return Response.json({
        tree: Object.keys(files).map(name => ({ path: name, mode: '100644', type: 'blob', sha: 'b'.repeat(40) })),
      });
    }
    const raw = `https://raw.githubusercontent.com/example/mods/${commit}/`;
    if (url.startsWith(raw) && Object.hasOwn(files, url.slice(raw.length))) return new Response(files[url.slice(raw.length)]);
    return new Response('Unexpected request', { status: 404 });
  };
  return {
    options: {
      repoInput: 'example/mods',
      branch: 'release',
      dataDir,
      localModsPath,
      fetchFn,
      folders: [folder],
      pins: new Map([[folder, { commit, packageId }]]),
      review: () => 'apply' as const,
    },
    cache,
    requests,
    target: path.join(localModsPath, folder),
  };
}

describe('pinned GitHub installs', () => {
  it('fetches only the requested folder from the pinned commit and preserves the branch cache', async () => {
    const f = fixture({
      [`${folderName}/About/About.xml`]: aboutXml(packageId),
      'MPCompat_Unselected/About/About.xml': aboutXml('example.other'),
    });

    const result = await installMpCompatFixes(f.options);

    expect(result.results).toMatchObject([{ ok: true, action: 'installed', packageIdLower: packageId }]);
    expect(f.requests).toEqual([
      `https://api.github.com/repos/example/mods/git/trees/${commit}?recursive=1`,
      `https://raw.githubusercontent.com/example/mods/${commit}/${folderName}/About/About.xml`,
    ]);
    expect(fs.readFileSync(f.cache, 'utf8')).toBe('{"version":2,"repos":{}}\n');
    expect(JSON.parse(fs.readFileSync(path.join(f.target, MPCOMPAT_META_FILE), 'utf8'))).toMatchObject({
      repo: 'example/mods', branch: 'release', commitSha: commit,
    });
  });

  it('previews separately requested folders using the same commit tree', async () => {
    const second = 'MPCompat_Second';
    const f = fixture({
      [`${folderName}/About/About.xml`]: aboutXml(packageId),
      [`${second}/About/About.xml`]: aboutXml('example.second'),
    });
    f.options.folders.push(second);
    f.options.pins.set(second, { commit, packageId: 'example.second' });
    const reviewed: string[] = [];

    const result = await installMpCompatFixes({
      ...f.options,
      review: review => {
        reviewed.push(review.folderName);
        return 'preview';
      },
    });

    expect(result.ok).toBe(true);
    expect(reviewed).toEqual([folderName, second]);
    expect(f.requests.filter(url => url.includes('/git/trees/'))).toHaveLength(1);
    expect(fs.readdirSync(f.options.localModsPath)).toEqual([]);
  });

  it('installs a local mod at the repository root', async () => {
    const f = fixture({ 'About/About.xml': aboutXml(packageId) }, 'mods');

    const result = await installMpCompatFixes({ ...f.options, scope: 'local' });

    expect(result.results).toMatchObject([{ ok: true, action: 'installed' }]);
    expect(fs.readFileSync(path.join(f.target, 'About', 'About.xml'), 'utf8')).toBe(aboutXml(packageId));
  });

  it('can abort before fetching the next pinned folder during preview', async () => {
    const second = 'MPCompat_Second';
    const f = fixture({
      [`${folderName}/About/About.xml`]: aboutXml(packageId),
      [`${second}/About/About.xml`]: aboutXml('example.second'),
    });
    f.options.folders.push(second);
    f.options.pins.set(second, { commit, packageId: 'example.second' });
    const reviewed: string[] = [];

    await expect(installMpCompatFixes({
      ...f.options,
      onStart: name => {
        if (name === second) throw new Error('Cancelled');
      },
      review: review => {
        reviewed.push(review.folderName);
        return 'preview';
      },
    })).rejects.toThrow('Cancelled');

    expect(reviewed).toEqual([folderName]);
    expect(f.requests.some(url => url.includes(second))).toBe(false);
    expect(fs.readdirSync(f.options.localModsPath)).toEqual([]);
  });

  it.each(['', 'example.wrong'])('rejects downloaded metadata with package ID "%s"', async id => {
    const f = fixture({ [`${folderName}/About/About.xml`]: aboutXml(id) });

    const result = await installMpCompatFixes(f.options);

    expect(result.results).toMatchObject([{ ok: false, error: expect.stringMatching(/package ID/i) }]);
    expect(fs.existsSync(f.target)).toBe(false);
  });

  it.each([undefined, 'example.wrong'])('preserves a destination with local package ID %s', async id => {
    const f = fixture({ [`${folderName}/About/About.xml`]: aboutXml(packageId) });
    fs.mkdirSync(path.join(f.target, 'About'), { recursive: true });
    if (id) fs.writeFileSync(path.join(f.target, 'About', 'About.xml'), aboutXml(id));
    fs.writeFileSync(path.join(f.target, 'keep.txt'), 'existing');

    const result = await installMpCompatFixes(f.options);

    expect(result.results).toMatchObject([{ ok: false, error: expect.stringMatching(/local folder/i) }]);
    expect(fs.readFileSync(path.join(f.target, 'keep.txt'), 'utf8')).toBe('existing');
  });

  it.each([undefined, 'release', 'A'.repeat(40)])('rejects an invalid or missing pinned commit %s without fetching', async invalid => {
    const f = fixture({});
    f.options.pins.clear();
    if (invalid) f.options.pins.set(folderName, { commit: invalid, packageId });

    const result = await installMpCompatFixes(f.options);

    expect(result.results).toMatchObject([{ ok: false, error: expect.stringMatching(/pin/i) }]);
    expect(f.requests).toEqual([]);
  });
});
