import type { Router } from 'express';
import { handle } from './handle.js';
import { checkPortable } from '../services/portable.js';
import { z } from 'zod';
import type { RouteContext } from '../services/catalog.js';
import {
  applyContents, capture, contentsSchema, draftSchema, listProfiles,
  preview, profileName, readProfile, saveProfile,
} from '../services/profiles.js';
import {
  createSnapshot, listSnapshots, previewSnapshot, readSnapshot, saveRecovery, snapshotPath,
} from '../services/snapshots.js';
import { openPathWithShell } from '../services/paths.js';

const portable = contentsSchema.extend({ format: z.literal('rimwebsort-profile-v1'), name: profileName });
const save = draftSchema.extend({ name: profileName, id: z.string().min(1).optional() });
const snapshot = draftSchema.extend({ name: profileName, copyFiles: z.boolean() });

export function registerProfileRoutes(router: Router, { store, getState, rebuildCache, invalidateCache }: RouteContext) {
  router.get('/profiles', handle(() => listProfiles(store)));
  router.post('/profiles', handle(req => {
    const draft = save.parse(req.body);
    return saveProfile(store, draft.name, capture(store, draft, getState().gameVersion.full), draft.id);
  }));
  router.get('/profiles/:id/export', handle(req => checkPortable(portable.parse(readProfile(store, String(req.params.id))))));
  router.post('/profiles/import', handle(req => {
    const profile = checkPortable(portable.parse(req.body));
    return saveProfile(store, profile.name, profile);
  }));

  router.get('/snapshots', handle(() => listSnapshots(store)));
  router.post('/snapshots', handle(req => {
    const draft = snapshot.parse(req.body);
    const state = rebuildCache();
    return createSnapshot(store, draft.name, capture(store, draft, state.gameVersion.full), state, draft.copyFiles);
  }));
  router.post('/snapshots/:id/open', handle(req => {
    const { id } = readSnapshot(store, String(req.params.id));
    openPathWithShell(snapshotPath(store, id));
    return { ok: true };
  }));

  // Preview and apply read the same inputs. Keep the final check, backup and writes synchronous.
  for (const kind of ['profiles', 'snapshots']) {
    for (const operation of ['preview', 'apply']) {
      router.post('/' + kind + '/:id/' + operation, handle(req => {
        const id = String(req.params.id);
        const state = kind === 'snapshots' ? rebuildCache() : getState();
        const before = capture(store, draftSchema.parse(req.body), state.gameVersion.full);
        const archived = kind === 'snapshots' ? readSnapshot(store, id) : null;
        const after = archived ? archived.contents : readProfile(store, id);
        const review = archived ? previewSnapshot(store, before, archived, state) : preview(store, before, after);
        if (operation === 'preview') return review;
        if (review.token !== req.body.token) throw new Error('The configuration changed. Preview again before applying.');
        const profileId = archived ? archived.profileId : id;
        saveRecovery(store, before, state);
        applyContents(store, after, profileId);
        invalidateCache();
        return { profileId };
      }));
    }
  }
}
