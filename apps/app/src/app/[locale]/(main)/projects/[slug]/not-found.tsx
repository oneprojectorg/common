import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { LuFolder } from 'react-icons/lu';

import { getTranslations } from '@/lib/i18n';

import { ButtonLink } from '@/components/ButtonLink';
import { PROJECTS_PATH } from '@/components/projects/paths';

const ProjectNotFound = async () => {
  const t = await getTranslations('projects.page');

  return (
    <Empty className="pt-24">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuFolder aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h1 />}>{t('missingTitle')}</EmptyTitle>
        <EmptyDescription>{t('missingDescription')}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <ButtonLink href={PROJECTS_PATH} variant="outline">
          {t('missingProjectsAction')}
        </ButtonLink>
      </EmptyContent>
    </Empty>
  );
};

export default ProjectNotFound;
