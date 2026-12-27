import { z } from 'zod';

export const userRulesSchema = z.object({
  rules: z.record(z.string(),
    z.object({
      loadAfter: z.array(z.string()).optional(),
      loadBefore: z.array(z.string()).optional(),
      loadTop: z.boolean().optional(),
      loadBottom: z.boolean().optional(),
      incompatibleWith: z.array(z.string()).optional(),
      comment: z.string().optional(),
    })
  ),
  ignoredMods: z.array(z.string()).default([]),
  ignoredReplacements: z.array(z.string()).optional(),
});

export const modMetaSchema = z.record(z.string(),
  z.object({
    tags: z.array(z.string()),
    color: z.string().optional(),
    notes: z.string().optional(),
    favorite: z.boolean().optional(),
    protection: z
      .object({
        lockMove: z.boolean().optional(),
        lockDeactivate: z.boolean().optional(),
        lockDelete: z.boolean().optional(),
      })
      .optional(),
  })
);

export const modGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string().optional(),
  collapsed: z.boolean(),
  modIds: z.array(z.string()),
});
