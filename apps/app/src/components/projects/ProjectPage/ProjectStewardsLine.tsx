import { Avatar, AvatarFallback } from '@op/sense/Avatar';
import { FacePile } from '@op/sense/FacePile';
import { cn } from '@op/sense/lib/utils';

import { useTranslations } from '@/lib/i18n';

import {
  type ProjectSteward,
  ProjectStewardAvatar,
} from './ProjectStewardLink';
import { ProjectStewardNames } from './ProjectStewardNames';

const MAX_FACES = 3;

/**
 * "Stewarded by ..." on the cover band: up to three faces and each name as a
 * link to the organization. Renders nothing for an empty list.
 */
export const ProjectStewardsLine = ({
  stewards,
  hasCover,
}: {
  stewards: Array<ProjectSteward>;
  /** The band shows a cover photo, so the underline takes its on-photo color. */
  hasCover: boolean;
}) => {
  const t = useTranslations('projects.page');

  if (stewards.length === 0) {
    return null;
  }

  const overflowCount = stewards.length - MAX_FACES;

  return (
    <span className="flex items-center gap-2">
      <FacePile
        aria-hidden
        items={[
          ...stewards
            .slice(0, MAX_FACES)
            .map((steward) => (
              <ProjectStewardAvatar
                key={steward.id}
                steward={steward}
                size="sm"
              />
            )),
          ...(overflowCount > 0
            ? [
                <Avatar key="overflow" size="sm">
                  <AvatarFallback className="bg-foreground text-background">
                    {t('moreStewardsCount', { count: overflowCount })}
                  </AvatarFallback>
                </Avatar>,
              ]
            : []),
        ]}
      />
      <span>
        {t.rich('stewardedBy', {
          names: () => (
            <ProjectStewardNames
              stewards={stewards}
              linkClassName={cn(
                'underline underline-offset-3',
                hasCover ? 'decoration-hero-foreground/60' : 'decoration-input',
              )}
            />
          ),
        })}
      </span>
    </span>
  );
};
