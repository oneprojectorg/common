import type { ProjectWithAccess } from '@op/api/encoders';
import { Card } from '@op/sense/Card';
import { LuMapPin } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { MapCanvas } from '@/components/decisions/location/dynamicMap';
import { useMapStyleUrl } from '@/components/decisions/location/mapConfig';

import { ProjectSideCard, ProjectSideSection } from './ProjectSideSection';
import { isLocationSectionShown } from './projectPageSections';

/** The Location section: a map and the address, read-only. */
export const ProjectLocationCard = ({
  location,
  canEdit,
}: {
  location: ProjectWithAccess['location'];
  canEdit: boolean;
}) => {
  const t = useTranslations('projects.page');

  if (!isLocationSectionShown({ location, canEdit })) {
    return null;
  }

  return (
    <ProjectSideSection title={t('locationHeading')}>
      {location ? (
        <ProjectLocationMap location={location} />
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

const ProjectLocationMap = ({
  location,
}: {
  location: NonNullable<ProjectWithAccess['location']>;
}) => {
  const t = useTranslations('projects.page');
  const styleUrl = useMapStyleUrl();
  const point = { lng: location.lng, lat: location.lat };

  return (
    <Card size="sm" className="gap-0 py-0">
      <MapCanvas
        styleUrl={styleUrl}
        center={point}
        marker={point}
        ariaLabel={t('locationMapLabel')}
        className="h-44 sm:h-44"
      />
      {location.address ? (
        <p className="flex items-start gap-2 p-6 text-base">
          <LuMapPin
            aria-hidden
            className="mt-1 size-4 shrink-0 text-muted-foreground"
          />
          <bdi>{location.address}</bdi>
        </p>
      ) : null}
    </Card>
  );
};
