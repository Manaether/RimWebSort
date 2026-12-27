import type { Router, Request, Response } from 'express';
import { z } from 'zod';
import { parseBody } from './parseBody.js';
import type { RouteContext } from '../services/catalog.js';
import { CORE_ID, EXPORT_FORMATS, makeSteamWebUrl } from '#shared';
import { parseModsConfigXmlContent, serializeModsConfigXml } from '../parsers/modsConfigParser.js';
import { readRimSortModLists } from '../parsers/rimsortDbLoader.js';
import { planListWorkshop, readWorkshopHints, withWorkshopHints } from '../services/listWorkshop.js';
import type { ModListEntry } from '../types.js';

export function registerModListsRoutes(router: Router, { store, getState }: RouteContext) {
  const modListSchema = z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(1000).default(''),
    tags: z.array(z.string()).default([]),
    activeMods: z.array(z.string()),
    gameVersion: z.string().optional(),
  });

  router.get('/modlists', (_req: Request, res: Response) => {
    res.json(store.getModLists());
  });

  router.get('/modlists/:id/workshop', (req, res) => {
    const list = store.getModLists().find(entry => entry.id === req.params.id);
    if (!list) {
      res.status(404).json({ error: 'Mod list not found' });
      return;
    }
    res.json(planListWorkshop(list, getState()));
  });

  router.post('/modlists', (req: Request, res: Response) => {
    const data = parseBody(modListSchema, req.body, res);
    if (!data) return;
    const state = getState();
    const now = new Date().toISOString();
    const entry: ModListEntry = {
      id: `list-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: data.name.trim(),
      description: data.description,
      tags: data.tags,
      gameVersion: data.gameVersion || state.gameVersion.full,
      activeMods: data.activeMods.map((id) => id.toLowerCase()),
      createdAt: now,
      updatedAt: now,
      source: 'local',
    };
    const lists = store.getModLists();
    lists.unshift(entry);
    store.saveModLists(lists);
    res.json(entry);
  });

  router.put('/modlists/:id', (req: Request, res: Response) => {
    const data = parseBody(modListSchema.partial(), req.body, res);
    if (!data) return;
    const lists = store.getModLists();
    const idx = lists.findIndex((l) => l.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Mod list not found' });
      return;
    }
    const updated: ModListEntry = {
      ...lists[idx],
      ...data,
      activeMods: data.activeMods
        ? data.activeMods.map((id) => id.toLowerCase())
        : lists[idx].activeMods,
      workshopHints: data.activeMods ? undefined : lists[idx].workshopHints,
      updatedAt: new Date().toISOString(),
    };
    lists[idx] = updated;
    store.saveModLists(lists);
    res.json(updated);
  });

  router.delete('/modlists/:id', (req: Request, res: Response) => {
    const lists = store.getModLists();
    const filtered = lists.filter((l) => l.id !== req.params.id);
    store.saveModLists(filtered);
    res.json({ ok: true });
  });

  router.post('/modlists/import-rimsort', (_req: Request, res: Response) => {
    const settings = store.getSettings();
    const imported = readRimSortModLists(settings.rimSortDataPath);
    const existing = store.getModLists();
    const existingIds = new Set(existing.map((l) => l.id));
    let added = 0;
    for (const item of imported) {
      if (!existingIds.has(item.id)) {
        existing.push(item);
        added++;
      } else {
        const idx = existing.findIndex((l) => l.id === item.id);
        if (idx !== -1) existing[idx] = item;
      }
    }
    store.saveModLists(existing);
    res.json({ importedCount: imported.length, addedCount: added, lists: existing });
  });

  router.post('/modlists/import-xml', (req: Request, res: Response) => {
    const schema = z.object({ name: z.string().min(1), xml: z.string().min(1) });
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    try {
      const config = parseModsConfigXmlContent(data.xml);
      const now = new Date().toISOString();
      const entry: ModListEntry = {
        id: `xml-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: data.name.trim(),
        description: 'Imported from XML',
        tags: ['Imported'],
        gameVersion: config.version,
        activeMods: config.activeMods,
        workshopHints: readWorkshopHints(data.xml, config.activeMods),
        createdAt: now,
        updatedAt: now,
        source: 'xml',
      };
      const lists = store.getModLists();
      lists.unshift(entry);
      store.saveModLists(lists);
      res.json(entry);
    } catch (err) {
      res.status(400).json({ error: `Invalid XML: ${(err as Error).message}` });
    }
  });

  router.post('/modlists/export', (req: Request, res: Response) => {
    const schema = z.object({
      format: z.enum(EXPORT_FORMATS),
      activeMods: z.array(z.string()),
      name: z.string().optional(),
    });
    const data = parseBody(schema, req.body, res);
    if (!data) return;
    const state = getState();
    const ids = data.activeMods.map((id) => id.toLowerCase());

    if (data.format === 'xml') {
      const xml = serializeModsConfigXml({
        version: state.gameVersion.full,
        activeMods: ids,
        knownExpansions: ids.filter(
          (id) => state.catalogById[id]?.source === 'official' && id !== CORE_ID
        ),
      });
      res.json({ content: withWorkshopHints(xml, ids, state.catalogById), mime: 'application/xml' });
      return;
    }

    if (data.format === 'workshopIds') {
      const wsIds = ids
        .map((id) => state.catalogById[id]?.workshopId || state.rimSortDbs.steamByPackageId[id]?.workshopId)
        .filter(Boolean);
      res.json({ content: wsIds.join('\n'), mime: 'text/plain' });
      return;
    }

    if (data.format === 'markdown') {
      const lines = [`# ${data.name || 'RimWorld Mod List'} (${ids.length} mods)`, ''];
      ids.forEach((id, i) => {
        const mod = state.catalogById[id];
        const wsId = mod?.workshopId || state.rimSortDbs.steamByPackageId[id]?.workshopId;
        const name = mod?.name || id;
        const link = wsId
          ? ` — [Workshop](${makeSteamWebUrl(wsId)})`
          : '';
        lines.push(`${i + 1}. **${name}** (\`${id}\`)${link}`);
      });
      res.json({ content: lines.join('\n'), mime: 'text/markdown' });
      return;
    }

    const lines = ids.map((id, i) => {
      const mod = state.catalogById[id];
      return `${i + 1}. ${mod?.name || id} [${id}]`;
    });
    res.json({ content: lines.join('\n'), mime: 'text/plain' });
  });
}
