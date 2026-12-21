import { getProfilePath } from '@/utils/getProfilePath';
import type { ReactNode } from 'react';
import { LuArchive, LuArchiveRestore } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { ProjectTimelineSystemRow } from './ProjectTimelineSystemRow';

type ProjectStatusActor = { name: string; slug: string; type: string };

/**
 * The timeline line of an archive, with its reason under it, or of a restore.
 * An archive whose reason update was deleted shows no reason.
 */
export const ProjectStatusTimelineRow = ({
  kind,
  actor,
  note,
  dateTime,
}: {
  kind: 'archived' | 'restored';
  /** Who made the change. Null when the profile was deleted. */
  actor: ProjectStatusActor | null;
  /** The reason of an archive. Omit for none. */
  note?: string;
  /** When it happened, as an ISO 8601 date. */
  dateTime: string;
}) => {
  const t = useTranslations('projects.updates');
  const isArchive = kind === 'archived';
  const Icon = isArchive ? LuArchive : LuArchiveRestore;

  const actorLink = () =>
    actor ? (
      <Link
        href={getProfilePath(actor)}
        className="text-primary underline underline-offset-2"
      >
        <bdi>{actor.name}</bdi>
      </Link>
    ) : null;

  let sentence: ReactNode;
  if (actor) {
    sentence = isArchive
      ? t.rich('archivedEvent', { actor: actorLink })
      : t.rich('restoredEvent', { actor: actorLink });
  } else {
    sentence = isArchive
      ? t('archivedEventNoActor')
      : t('restoredEventNoActor');
  }

  return (
    <ProjectTimelineSystemRow
      icon={<Icon className="size-5" />}
      dateTime={dateTime}
      detail={note ? <bdi>{note}</bdi> : undefined}
    >
      {sentence}
    </ProjectTimelineSystemRow>
  );
};
