import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

import { PostUpdate } from '@/components/PostUpdate';

import { ProjectUpdateStatusSelect } from './ProjectUpdateStatusSelect';

type ProjectUpdatesUnbuiltAction = 'update_status';

const PROJECT_UPDATE_CHARACTER_LIMIT = 480;

// No project has a phase yet, so the select always shows the first option.
const CURRENT_STATUS_OPTION = 'stay';

/** The composer at the top of the Updates column, for the people who manage the project. */
export const ProjectUpdateComposer = ({ profileId }: { profileId: string }) => {
  const t = useTranslations('projects');
  const showNotBuiltYet = useNotBuiltYet();

  const statusOptions = [
    {
      id: CURRENT_STATUS_OPTION,
      label: t('updates.statusStayOption', {
        phase: t('page.statusNotStarted'),
      }),
    },
    {
      id: 'in-progress',
      label: t('updates.statusMoveOption', {
        phase: t('page.statusInProgress'),
      }),
    },
    {
      id: 'complete',
      label: t('updates.statusMoveOption', {
        phase: t('page.statusComplete'),
      }),
    },
    { id: 'hold', label: t('updates.statusHoldOption') },
    { id: 'drop', label: t('updates.statusDropOption') },
  ];

  return (
    <PostUpdate
      profileId={profileId}
      className="p-4"
      characterLimit={PROJECT_UPDATE_CHARACTER_LIMIT}
      placeholder={t('updates.composerPlaceholder')}
      fieldLabel={t('updates.composerLabel')}
      label={t('updates.postAction')}
      emptyPostError={t('updates.emptyPostError')}
      createErrorMessage={t('updates.postError')}
      onSuccess={() =>
        toast.success(t('updates.postedTitle'), {
          description: t('updates.postedDescription'),
        })
      }
      toolbarActions={
        <ProjectUpdateStatusSelect
          className="me-auto"
          label={t('updates.statusLabel')}
          options={statusOptions}
          value={CURRENT_STATUS_OPTION}
          onChange={() => showNotBuiltYet('update_status')}
        />
      }
    />
  );
};

const useNotBuiltYet = () => {
  const t = useTranslations('projects');

  return (_action: ProjectUpdatesUnbuiltAction) => {
    toast(t('notBuiltYet'));
  };
};
