import { Button } from '@op/sense/Button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { LuFolder, LuPlus } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

/**
 * Shown on "Your projects" when the person may create a project in an
 * organization, and no organization of theirs stewards one yet.
 */
export const YourProjectsStewardEmptyState = ({
  organizationName,
  onCreateProject,
}: {
  /** The organization a new project starts with. */
  organizationName: string;
  onCreateProject: () => void;
}) => {
  const t = useTranslations('projects.list');

  return (
    <Empty className="pt-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuFolder aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h2 />}>{t('yoursStewardEmptyTitle')}</EmptyTitle>
        <EmptyDescription>
          {t.rich('yoursStewardEmptyDescription', {
            organization: organizationName,
            bdi: (chunks) => <bdi>{chunks}</bdi>,
          })}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={onCreateProject}>
          <LuPlus data-icon="inline-start" />
          {t('createProjectAction')}
        </Button>
      </EmptyContent>
    </Empty>
  );
};
