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
import {
  type ProjectSteward,
  ProjectStewardAvatar,
  ProjectStewardLink,
} from './ProjectStewardLink';
import { isStewardsSectionShown } from './projectPageSections';

/**
 * The Stewards section: each steward organization with a link to its page and
 * its one-line description. Editing the stewards is not built yet.
 */
export const ProjectStewardsCard = ({
  stewards,
  pending,
  canEdit,
  canStartEditing,
}: {
  stewards: Array<ProjectSteward>;
  /** Organizations asked to steward that did not accept yet. Shown only to an editor. */
  pending: Array<ProjectSteward>;
  canEdit: boolean;
  /** False while another section is in edit mode, which hides the Edit action. */
  canStartEditing: boolean;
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
        canEdit && canStartEditing ? (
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

const ProjectStewardRow = ({
  steward,
  detail,
}: {
  steward: ProjectSteward;
  detail?: string;
}) => (
  <ProjectSideRow className="flex items-center gap-3">
    <ProjectStewardAvatar steward={steward} size="lg" />
    <div className="flex min-w-0 flex-col items-start text-base">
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
  </ProjectSideRow>
);
