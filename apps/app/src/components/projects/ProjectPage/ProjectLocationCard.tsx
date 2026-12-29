import type { ProjectWithAccess } from '@op/api/encoders';
import { Card } from '@op/sense/Card';
import { cn } from '@op/sense/lib/utils';
import type { ReactNode } from 'react';
import { LuMap, LuMapPin } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { MapCanvas } from '@/components/decisions/location/dynamicMap';
import { useMapStyleUrl } from '@/components/decisions/location/mapConfig';

import { ProjectSideCard, ProjectSideSection } from './ProjectSideSection';
import { isLocationSectionShown } from './projectPageSections';

/** The Location section: a map and the address, read-only. */
export const ProjectLocationCard = ({
  location,
  canEdit,
  action,
  processMap,
}: {
  location: ProjectWithAccess['location'];
  canEdit: boolean;
  /** The map of the process's projects, with this project in focus. Omit for no link. */
  processMap?: { href: string; processName: string };
  /** Shown at the end of the title row, for example the Edit link. Omit for none. */
  action?: ReactNode;
}) => {
  const t = useTranslations('projects.page');

  if (!isLocationSectionShown({ location, canEdit })) {
    return null;
  }

  return (
    <ProjectSideSection title={t('locationHeading')} action={action}>
      {location ? (
        <ProjectLocationMapCard location={location}>
          {location.address ? (
            <ProjectLocationAddress address={location.address} />
          ) : null}
          {processMap ? (
            <Link
              href={processMap.href}
              className="flex items-center gap-2 text-primary"
            >
              <LuMap aria-hidden className="size-4 shrink-0" />
              <span>
                {t.rich('seeOnProcessMapLink', {
                  process: processMap.processName,
                  bdi: (chunks) => <bdi>{chunks}</bdi>,
                })}
              </span>
            </Link>
          ) : null}
        </ProjectLocationMapCard>
      ) : (
        <ProjectSideCard>
          <p className="text-base text-muted-foreground">
            {t('locationEmpty')}
          </p>
        </ProjectSideCard>
      )}
    </ProjectSideSection>
  );
};

/**
 * The card of the Location section: the map of the place, when there is one,
 * over the body. The same card holds the address in the read view and the
 * editor in edit mode, so the page does not shift when edit mode opens.
 */
export const ProjectLocationMapCard = ({
  location,
  children,
}: {
  location: ProjectWithAccess['location'];
  children?: ReactNode;
}) => {
  const t = useTranslations('projects.page');
  const styleUrl = useMapStyleUrl();

  return (
    <Card size="sm" className="gap-0 py-0">
      {location ? (
        <MapCanvas
          styleUrl={styleUrl}
          center={{ lng: location.lng, lat: location.lat }}
          marker={{ lng: location.lng, lat: location.lat }}
          markerTone="primary"
          interactive={false}
          showZoomControl={false}
          ariaLabel={t('locationMapLabel')}
          className="h-42 sm:h-42"
        />
      ) : null}
      {children ? (
        <div
          className={cn(
            'flex flex-col gap-6 text-base',
            location ? 'px-6 pt-4 pb-6' : 'p-6',
          )}
        >
          {children}
        </div>
      ) : null}
    </Card>
  );
};

/** The address of the place, after a map pin. */
export const ProjectLocationAddress = ({ address }: { address: string }) => (
  <p className="flex min-w-0 flex-1 items-start gap-2">
    <LuMapPin
      aria-hidden
      className="mt-1 size-4 shrink-0 text-muted-foreground"
    />
    <bdi>{address}</bdi>
  </p>
);
