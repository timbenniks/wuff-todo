import { z } from "zod";
import { idSchema, versionSchema, operationSchema } from "../../platform/core";

export const updateMissionSettingsInput = operationSchema
  .extend({
    version: versionSchema,
    listId: idSchema.nullable(),
    collectionId: idSchema.nullable(),
  })
  .strict();
export type MissionSettings = {
  version: number;
  listId: string | null;
  collectionId: string | null;
  listUnavailable: boolean;
  lists: { id: string; title: string }[];
  collections: { id: string; name: string; date: string }[];
};
