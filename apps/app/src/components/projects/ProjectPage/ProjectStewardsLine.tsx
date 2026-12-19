import { Avatar, AvatarFallback } from '@op/sense/Avatar';
import { FacePile } from '@op/sense/FacePile';
import { cn } from '@op/sense/lib/utils';
import { useLocale } from 'next-intl';

import { useTranslations } from '@/lib/i18n';

import {
  type ProjectSteward,
  ProjectStewardAvatar,
  ProjectStewardLink,
} from './ProjectStewardLink';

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
  const locale = useLocale();

  if (stewards.length === 0) {
    return null;
  }

  const nameParts = new Intl.ListFormat(locale, {
    style: 'long',
    type: 'conjunction',
  }).formatToParts(stewards.map((steward) => steward.name));
  // `formatToParts` keeps the input order, so the nth name part is the nth steward.
  const unnamedStewards = [...stewards];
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
          names: () =>
            nameParts.map((part) => {
              const steward =
                part.type === 'element' ? unnamedStewards.shift() : undefined;

              if (!steward) {
                return part.value;
              }

              return (
                <ProjectStewardLink
                  key={steward.id}
                  steward={steward}
                  className={cn(
                    'underline underline-offset-3',
                    hasCover
                      ? 'decoration-hero-foreground/60'
                      : 'decoration-input',
                  )}
                >
                  <bdi>{part.value}</bdi>
                </ProjectStewardLink>
              );
            }),
        })}
      </span>
    </span>
  );
};
