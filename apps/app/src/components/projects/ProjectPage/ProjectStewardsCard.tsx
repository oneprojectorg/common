import { Card, CardContent } from '@op/sense/Card';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { toast } from '@op/sense/Toast';
import { LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProjectSideAction, ProjectSideSection } from './ProjectSideSection';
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
  const tProjects = useTranslations('projects');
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
            onClick={() => toast(tProjects('notBuiltYet'))}
          />
        ) : null
      }
    >
      <Card size="sm">
        <CardContent>
          {isEmpty ? (
            <p className="text-sm text-muted-foreground">
              {t('stewardsEmpty')}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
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
            </ul>
          )}
        </CardContent>
      </Card>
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
  <li className="flex items-center gap-3">
    <ProfileAvatar
      name={steward.name}
      src={steward.avatarUrl}
      alt={steward.name}
      size="lg"
    />
    <div className="flex min-w-0 flex-col">
      <p
        dir="auto"
        className="truncate text-sm font-strong ltr:text-left rtl:text-right"
      >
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
  </li>
);
