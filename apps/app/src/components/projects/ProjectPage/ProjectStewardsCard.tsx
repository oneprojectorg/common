import type { ReactNode } from 'react';

import { useTranslations } from '@/lib/i18n';

import {
  ProjectSideCard,
  ProjectSideRow,
  ProjectSideRowsCard,
  ProjectSideSection,
} from './ProjectSideSection';
import {
  type ProjectSteward,
  ProjectStewardAvatar,
  ProjectStewardLink,
} from './ProjectStewardLink';
import { isStewardsSectionShown } from './projectPageSections';

/**
 * The Stewards section: each steward organization with a link to its page and
 * its one-line description, then each organization that was asked and did not
 * accept yet.
 */
export const ProjectStewardsCard = ({
  stewards,
  pending,
  canEdit,
  action,
}: {
  stewards: Array<ProjectSteward>;
  /** Organizations asked to steward that did not accept yet. Shown only to an editor. */
  pending: Array<ProjectSteward>;
  canEdit: boolean;
  /** Shown at the end of the title row, for example the Edit action. Omit for none. */
  action?: ReactNode;
}) => {
  const t = useTranslations('projects.page');

  if (!isStewardsSectionShown({ stewardCount: stewards.length, canEdit })) {
    return null;
  }

  const visiblePending = canEdit ? pending : [];
  const isEmpty = stewards.length === 0 && visiblePending.length === 0;

  return (
    <ProjectSideSection title={t('stewardsHeading')} action={action}>
      {isEmpty ? (
        <ProjectSideCard>
          <p className="text-base text-muted-foreground">
            {t('stewardsEmpty')}
          </p>
        </ProjectSideCard>
      ) : (
        <ProjectSideRowsCard>
          {stewards.map((steward) => (
            <ProjectStewardRow
              key={steward.id}
              steward={steward}
              detail={steward.bio ?? undefined}
            />
          ))}
          {visiblePending.map((steward) => (
            <ProjectStewardRow
              key={steward.id}
              steward={steward}
              detail={t('stewardPendingStatus')}
            />
          ))}
        </ProjectSideRowsCard>
      )}
    </ProjectSideSection>
  );
};

/** One steward row: avatar, name link, one line under it, and an optional action. */
export const ProjectStewardRow = ({
  steward,
  detail,
  action,
}: {
  steward: ProjectSteward;
  detail?: string;
  /** Shown at the end of the row, for example Remove. Omit for none. */
  action?: ReactNode;
}) => (
  <ProjectSideRow className="flex items-center gap-3">
    <ProjectStewardAvatar steward={steward} size="lg" />
    <div className="flex min-w-0 flex-1 flex-col items-start text-base">
      <ProjectStewardLink
        steward={steward}
        dir="auto"
        className="block w-full truncate ltr:text-left rtl:text-right"
      >
        {steward.name}
      </ProjectStewardLink>
      {detail ? (
        <p
          dir="auto"
          className="w-full truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
        >
          {detail}
        </p>
      ) : null}
    </div>
    {action}
  </ProjectSideRow>
);
