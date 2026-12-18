import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { useNotBuiltYet } from '../notBuiltYet';
import {
  ProjectSideAction,
  ProjectSideCard,
  ProjectSideRow,
  ProjectSideRowsCard,
  ProjectSideSection,
} from './ProjectSideSection';
import { isStewardsSectionShown } from './projectPageSections';

interface ProjectStewardOrganization {
  id: string;
  name: string;
  avatarUrl?: string;
  /** The organization's one-line description. Omit for none. */
  description?: string;
}

/**
 * The Stewards section. Static: no steward organization exists yet, so the
 * page passes empty lists.
 */
export const ProjectStewardsCard = ({
  stewards,
  pending,
  canEdit,
}: {
  stewards: Array<ProjectStewardOrganization>;
  /** Organizations asked to steward that did not accept yet. Shown only to an editor. */
  pending: Array<ProjectStewardOrganization>;
  canEdit: boolean;
}) => {
  const t = useTranslations('projects.page');
  const showNotBuiltYet = useNotBuiltYet();
  const tRoot = useTranslations();

  if (!isStewardsSectionShown({ stewardCount: stewards.length, canEdit })) {
    return null;
  }

  const visiblePending = canEdit ? pending : [];
  const isEmpty = stewards.length === 0 && visiblePending.length === 0;

  return (
    <ProjectSideSection
      title={t('stewardsHeading')}
      action={
        canEdit ? (
          <ProjectSideAction
            icon={<LuPencil aria-hidden />}
            label={tRoot('Edit')}
            onClick={() => showNotBuiltYet('page_stewards_edit')}
          />
        ) : null
      }
    >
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
              detail={steward.description}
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

const ProjectStewardRow = ({
  steward,
  detail,
}: {
  steward: ProjectStewardOrganization;
  detail?: string;
}) => (
  <ProjectSideRow className="flex items-center gap-3">
    <ProfileAvatar
      name={steward.name}
      src={steward.avatarUrl}
      alt={steward.name}
      size="lg"
    />
    <div className="flex min-w-0 flex-col">
      <p dir="auto" className="truncate text-base ltr:text-left rtl:text-right">
        {steward.name}
      </p>
      {detail ? (
        <p
          dir="auto"
          className="truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
        >
          {detail}
        </p>
      ) : null}
    </div>
  </ProjectSideRow>
);
