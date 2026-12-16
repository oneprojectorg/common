import { type DbClient, db as defaultDb } from '@op/db/client';
import { logger } from '@op/logging';

import {
  type ProcessPhaseWithProfile,
  listPhasesByInstance,
  toInstanceDataPhase,
} from './phaseHelpers';
import { getFormJsonSchemas } from './resolveProposalFormSchema';
import {
  type PhaseInstanceData,
  getBlobFormSchemaIds,
  getBlobPhases,
} from './schemas/instanceData';
import type { FormJsonSchema } from './types';

interface InstanceWithData {
  id: string;
  instanceData: unknown;
}

// Stays after the migration: an instance whose phases are loaded, by the resolver now or a query relation later.
export type InstanceWithPhases<T> = T & {
  readonly phases: PhaseInstanceData[];
};

type ProfileWithInstancePhases<
  T extends { processInstance: InstanceWithData | null },
> = Omit<T, 'processInstance'> & {
  processInstance: InstanceWithPhases<NonNullable<T['processInstance']>> | null;
};

export const getPhases = async ({
  instance,
  db = defaultDb,
}: {
  instance: InstanceWithData;
  db?: DbClient;
}): Promise<PhaseInstanceData[]> =>
  (await resolvePhases({ instance, db })).phases;

export const resolvePhases = async <T extends InstanceWithData>({
  instance,
  db = defaultDb,
}: {
  instance: T;
  db?: DbClient;
}): Promise<InstanceWithPhases<T>> =>
  withPhases({
    instance,
    ...(await loadRows({ db, instances: [instance] })),
  });

// TODO: remove when instanceData.phases is dropped.
export const attachBlobPhases = <T extends InstanceWithData>({
  instance,
  formSchemasById,
}: {
  instance: T;
  // The forms the blob phases point at, from `getBlobFormSchemas`.
  formSchemasById: ReadonlyMap<string, FormJsonSchema>;
}): InstanceWithPhases<T> => ({
  ...instance,
  phases: getBlobPhases({
    instanceData: instance.instanceData,
    formSchemasById,
  }),
});

/** The forms the blob phases of `instances` point at. */
export const getBlobFormSchemas = ({
  instances,
  db,
}: {
  instances: readonly InstanceWithData[];
  db: DbClient;
}): Promise<ReadonlyMap<string, FormJsonSchema>> =>
  getFormJsonSchemas(
    instances.flatMap(({ instanceData }) => getBlobFormSchemaIds(instanceData)),
    db,
  );

// `id` and `slug` are `null` while the decision still reads instanceData.phases.
export type Phase = PhaseInstanceData & {
  id: string | null;
  slug: string | null;
};

export const toPhases = async ({
  instance,
  storedPhases,
  db = defaultDb,
}: {
  instance: InstanceWithData;
  storedPhases: ProcessPhaseWithProfile[];
  db?: DbClient;
}): Promise<Phase[]> =>
  storedPhases.length > 0
    ? storedPhases.map((phase) => ({
        ...toInstanceDataPhase(phase),
        id: phase.id,
        slug: phase.slug,
      }))
    : getBlobPhases({
        instanceData: instance.instanceData,
        formSchemasById: await getBlobFormSchemas({
          instances: [instance],
          db,
        }),
      }).map((phase) => ({
        ...phase,
        id: null,
        slug: null,
      }));

// For a writer that already holds the instance's rows.
export const attachPhaseRows = async <T extends InstanceWithData>({
  instance,
  storedPhases,
  db = defaultDb,
}: {
  instance: T;
  storedPhases: ProcessPhaseWithProfile[];
  db?: DbClient;
}): Promise<InstanceWithPhases<T>> =>
  storedPhases.length > 0
    ? { ...instance, phases: storedPhases.map(toInstanceDataPhase) }
    : attachBlobPhases({
        instance,
        formSchemasById: await getBlobFormSchemas({
          instances: [instance],
          db,
        }),
      });

export const resolvePhasesForAll = async <T extends InstanceWithData>({
  instances,
  db = defaultDb,
}: {
  instances: T[];
  db?: DbClient;
}): Promise<InstanceWithPhases<T>[]> => {
  const loaded = await loadRows({ db, instances });
  return instances.map((instance) => withPhases({ instance, ...loaded }));
};

export const resolveProfilePhases = async <
  T extends { processInstance: InstanceWithData | null },
>({
  profile,
  phases,
  db = defaultDb,
}: {
  profile: T;
  phases?: ProcessPhaseWithProfile[];
  db?: DbClient;
}): Promise<ProfileWithInstancePhases<T>> => {
  const instance = profile.processInstance;
  if (!instance) {
    return { ...profile, processInstance: null };
  }

  return {
    ...profile,
    processInstance: phases
      ? await attachPhaseRows({ instance, storedPhases: phases, db })
      : await resolvePhases({ instance, db }),
  };
};

export const resolveProfilePhasesForAll = async <
  T extends { processInstance: InstanceWithData | null },
>({
  profiles,
  db = defaultDb,
}: {
  profiles: T[];
  db?: DbClient;
}): Promise<ProfileWithInstancePhases<T>[]> => {
  const loaded = await loadRows({
    db,
    instances: profiles.flatMap(({ processInstance }) =>
      processInstance ? [processInstance] : [],
    ),
  });

  return profiles.map((profile) => ({
    ...profile,
    processInstance: profile.processInstance
      ? withPhases({ instance: profile.processInstance, ...loaded })
      : null,
  }));
};

type LoadedRows = {
  rowsById: Map<string, PhaseInstanceData[]>;
  blobFormSchemasById: ReadonlyMap<string, FormJsonSchema>;
};

const loadRows = async ({
  db,
  instances,
}: {
  db: DbClient;
  instances: InstanceWithData[];
}): Promise<LoadedRows> => {
  const rowsById = await listPhasesByInstance({
    db,
    processInstanceIds: instances.map(({ id }) => id),
  });

  // TODO: drop the blob fallback when instanceData.phases is dropped.
  const withoutRows = instances.filter(({ id }) => !rowsById.has(id));
  if (withoutRows.length > 0) {
    logger.debug('Decision has no phase rows; reading instanceData.phases', {
      processInstanceIds: withoutRows.map(({ id }) => id),
    });
  }

  return {
    rowsById,
    blobFormSchemasById: await getBlobFormSchemas({
      instances: withoutRows,
      db,
    }),
  };
};

const withPhases = <T extends InstanceWithData>({
  instance,
  rowsById,
  blobFormSchemasById,
}: LoadedRows & { instance: T }): InstanceWithPhases<T> => {
  const rows = rowsById.get(instance.id);
  return rows
    ? { ...instance, phases: rows }
    : attachBlobPhases({ instance, formSchemasById: blobFormSchemasById });
};
