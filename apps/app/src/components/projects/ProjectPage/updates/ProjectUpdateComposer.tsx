import { useUser } from '@/utils/UserProvider';
import { toast } from '@op/sense/Toast';

import { useTranslations } from '@/lib/i18n';

import { PostUpdate } from '@/components/PostUpdate';

import { useNotBuiltYet } from '../../notBuiltYet';
import { PROJECT_STATUS_LABEL_KEYS } from '../../projectStatus';
import { ProjectUpdateStatusSelect } from './ProjectUpdateStatusSelect';

const PROJECT_UPDATE_CHARACTER_LIMIT = 480;

// No project has a phase yet, so the select always shows the first option.
const CURRENT_STATUS_OPTION = 'stay';

/** The composer at the top of the Updates column, for the people who manage the project. */
export const ProjectUpdateComposer = ({ profileId }: { profileId: string }) => {
  const t = useTranslations('projects');
  const showNotBuiltYet = useNotBuiltYet();
  const { user } = useUser();
  const profileName = user?.currentProfile?.name;

  const statusOptions = [
    {
      id: CURRENT_STATUS_OPTION,
      label: t('updates.statusStayOption', {
        phase: t(PROJECT_STATUS_LABEL_KEYS.notStarted),
      }),
    },
    {
      id: 'in-progress',
      label: t('updates.statusMoveOption', {
        phase: t(PROJECT_STATUS_LABEL_KEYS.inProgress),
      }),
    },
    {
      id: 'complete',
      label: t('updates.statusMoveOption', {
        phase: t(PROJECT_STATUS_LABEL_KEYS.complete),
      }),
    },
    { id: 'hold', label: t('updates.statusHoldOption') },
    { id: 'drop', label: t('updates.statusDropOption') },
  ];

  return (
    <PostUpdate
      profileId={profileId}
      className="gap-4 p-4 shadow-2xs"
      classNames={{
        field: 'ps-0',
        mediaButton: 'ms-0 px-3 hover:bg-accent',
        toolbar: 'border-transparent',
        counter: 'tabular-nums',
      }}
      buttonSize="sm"
      avatarTitle={
        profileName
          ? t('updates.composerAvatarTitle', { name: profileName })
          : undefined
      }
      characterLimit={PROJECT_UPDATE_CHARACTER_LIMIT}
      maxLength={PROJECT_UPDATE_CHARACTER_LIMIT}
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
          className="me-auto shrink-0"
          label={t('updates.statusLabel')}
          options={statusOptions}
          value={CURRENT_STATUS_OPTION}
          onChange={() => showNotBuiltYet('update_status')}
        />
      }
    />
  );
};
