import { db } from '@op/db/client';

import {
  type Paginated,
  decodeCursor,
  encodeCursor,
  getCursorCondition,
} from '../../utils';
import { type Project, projectReadShape, toProject } from './projectRead';
import type { ListProjectsInput } from './schemas';

type ProjectCursor = { value: string; id: string };

/** Every project, newest first. */
export const listProjects = async ({
  cursor,
  limit,
}: ListProjectsInput): Promise<Paginated<Project>> => {
  const decodedCursor = cursor ? decodeCursor<ProjectCursor>(cursor) : null;

  const rows = await db.query.projects.findMany({
    ...projectReadShape,
    where: decodedCursor
      ? {
          RAW: (table) =>
            getCursorCondition({
              column: table.createdAt,
              tieBreakerColumn: table.id,
              cursor: decodedCursor,
              direction: 'desc',
            }),
        }
      : undefined,
    orderBy: { createdAt: 'desc', id: 'desc' },
    limit: limit + 1,
  });

  const items = rows.slice(0, limit);
  const lastItem = items.at(-1);
  const next =
    rows.length > limit && lastItem?.createdAt != null
      ? encodeCursor<ProjectCursor>({
          value: lastItem.createdAt,
          id: lastItem.id,
        })
      : null;

  return { items: items.map(toProject), next };
};
