'use client';

import { getPublicUrl } from '@/utils';
import { trpc } from '@op/api/client';
import type { ListedProject } from '@op/api/encoders';
import type { ProjectStatusKind } from '@op/common/client';
import { Button } from '@op/sense/Button';
import { Item, ItemContent, ItemMedia } from '@op/sense/Item';
import type { MapMarkerTone } from '@op/sense/Map';
import { cn } from '@op/sense/lib/utils';
import Image from 'next/image';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { LuFolder } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  DEFAULT_LOCATION_FIELD_MAP_VIEW,
  useMapStyleUrl,
} from '@/components/decisions/location/mapConfig';

import { ProjectLastUpdated } from '../ProjectsList/ProjectLastUpdated';
import { ProjectStatusLabel } from '../ProjectsList/ProjectStatusLabel';
import { ProjectStewardsLine } from '../ProjectsList/ProjectStewardsLine';
import { ProjectUpdateDueText } from '../UpdateCadence/ProjectUpdateDueText';
import { ProcessProjectSheet } from './ProcessProjectSheet';
import type { ProjectMapPin } from './ProjectsMapCanvas';
import { ProjectsMapCanvas } from './dynamicProjectsMap';
import { trackProcessProjectPanelOpened } from './processProjectsAnalytics';
import { useProjectProposalSummary } from './useProjectProposalSummary';

interface ProcessProjectsMapProps {
  instanceId: string;
  processName: string;
  /** The loaded pages of the list, with its filters and order. */
  projects: ListedProject[];
  /** The slug of the project in focus. Null for none. */
  focusedProjectSlug: string | null;
  onFocusedProjectChange: (slug: string | null) => void;
}

/** The pin colour of each status kind. On hold keeps its phase's colour. */
const PIN_TONES: Record<ProjectStatusKind, MapMarkerTone> = {
  not_started: 'outline',
  in_progress: 'primary',
  complete: 'success',
  dropped: 'muted',
  archived: 'outline',
};

/**
 * The map view of a process's projects: compact cards beside a map with a pin
 * per located project. A pin selects its card; a card opens the project in a
 * side panel. A project with no place has a card and no pin.
 */
export const ProcessProjectsMap = ({
  instanceId,
  processName,
  projects,
  focusedProjectSlug,
  onFocusedProjectChange,
}: ProcessProjectsMapProps) => {
  const t = useTranslations('projects.processTab');
  const styleUrl = useMapStyleUrl();
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  // A link centers the map on its project once; later selections keep the camera.
  const [linkedSlug] = useState(focusedProjectSlug);
  const cards = useRef(new Map<string, HTMLElement>());

  const pins = useMemo(() => getProjectMapPins(projects), [projects]);
  const selected =
    projects.find(({ slug }) => slug === focusedProjectSlug) ?? null;
  const linked = useLinkedProjectLocation({ projects, slug: linkedSlug });

  useEffect(() => {
    if (selected) {
      cards.current.get(selected.id)?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);

  const openProject = (project: ListedProject) => {
    trackProcessProjectPanelOpened({
      processInstanceId: instanceId,
      projectId: project.id,
    });
    onFocusedProjectChange(project.slug);
    setOpenSlug(project.slug);
  };

  const togglePin = (id: string) => {
    const project = projects.find((candidate) => candidate.id === id);
    if (!project) {
      return;
    }
    onFocusedProjectChange(
      project.slug === focusedProjectSlug ? null : project.slug,
    );
  };

  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-5 lg:items-start lg:gap-6">
      <div className="h-95 overflow-hidden rounded-lg border lg:sticky lg:top-20 lg:order-last lg:col-span-3 lg:h-160">
        <ProjectsMapCanvas
          styleUrl={styleUrl}
          pins={pins}
          fallbackView={DEFAULT_LOCATION_FIELD_MAP_VIEW}
          focus={linked ?? undefined}
          selectedId={selected?.id ?? null}
          highlightedId={highlightedId}
          onPinClick={togglePin}
          ariaLabel={t('mapLabel', { process: processName })}
          className="h-full sm:h-full"
        />
      </div>
      <ul className="flex flex-col gap-3 lg:col-span-2">
        {projects.map((project) => (
          <li
            key={project.id}
            ref={(element) => {
              if (element) {
                cards.current.set(project.id, element);
              } else {
                cards.current.delete(project.id);
              }
            }}
          >
            <ProcessProjectMapCard
              project={project}
              isSelected={project.id === selected?.id}
              onOpen={() => openProject(project)}
              onHighlightChange={(isHighlighted) =>
                setHighlightedId(isHighlighted ? project.id : null)
              }
            />
          </li>
        ))}
      </ul>
      <ProcessProjectSheet slug={openSlug} onClose={() => setOpenSlug(null)} />
    </div>
  );
};

/** One pin per project that has a place, in the colour of its status. */
export const getProjectMapPins = (projects: ListedProject[]): ProjectMapPin[] =>
  projects.flatMap((project) =>
    project.location
      ? [
          {
            id: project.id,
            label: project.name,
            lng: project.location.lng,
            lat: project.location.lat,
            tone: PIN_TONES[project.status.kind],
          },
        ]
      : [],
  );

/**
 * The place of the project a link focused. A project outside the loaded
 * pages is read on its own, so the camera still goes to it.
 */
const useLinkedProjectLocation = ({
  projects,
  slug,
}: {
  projects: ListedProject[];
  slug: string | null;
}) => {
  const loaded = projects.find((project) => project.slug === slug);
  const { data } = trpc.projects.get.useQuery(
    { slug: slug ?? '' },
    { enabled: slug !== null && !loaded, retry: false },
  );
  const location = loaded?.location ?? data?.location ?? null;

  return location ? { lng: location.lng, lat: location.lat } : null;
};

/** A compact card: cover, name, place, stewards, status and last update. */
const ProcessProjectMapCard = ({
  project,
  isSelected,
  onOpen,
  onHighlightChange,
}: {
  project: ListedProject;
  isSelected: boolean;
  onOpen: () => void;
  onHighlightChange: (isHighlighted: boolean) => void;
}) => {
  const coverUrl = getPublicUrl(project.headerImage?.name);

  return (
    <Item
      variant="outline"
      className={cn(
        'relative flex-nowrap items-start gap-4 bg-card hover:bg-muted',
        isSelected && 'ring-2 ring-primary',
      )}
      onMouseEnter={() => onHighlightChange(true)}
      onMouseLeave={() => onHighlightChange(false)}
    >
      <ItemMedia className="relative size-16 shrink-0 overflow-hidden rounded-md border bg-muted text-muted-foreground">
        {coverUrl ? (
          <Image
            src={coverUrl}
            alt=""
            fill
            sizes="4rem"
            className="object-cover"
          />
        ) : (
          <LuFolder className="size-6" aria-hidden />
        )}
      </ItemMedia>
      <ItemContent className="min-w-0 gap-1">
        {/* The name is the control; its hit area covers the card. */}
        <Button
          variant="bare"
          onClick={onOpen}
          onFocus={() => onHighlightChange(true)}
          onBlur={() => onHighlightChange(false)}
          aria-current={isSelected || undefined}
          className="static justify-start text-start whitespace-normal after:absolute after:inset-0 after:rounded-lg focus-visible:ring-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50"
        >
          <span className="text-title font-normal text-balance">
            <bdi>{project.name}</bdi>
          </span>
        </Button>
        <ProcessProjectMeta project={project} />
        <ProjectStewardsLine stewards={project.stewards} />
        <div className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
          <ProjectStatusLabel status={project.status} onHold={project.onHold} />
          <span aria-hidden>·</span>
          {project.nextUpdateDueOn ? (
            <ProjectUpdateDueText project={project} />
          ) : (
            <ProjectLastUpdated lastUpdatedAt={project.lastUpdatedAt} />
          )}
        </div>
      </ItemContent>
    </Item>
  );
};

/** Where the project is, or that it has no place, then its category and amount. */
const ProcessProjectMeta = ({ project }: { project: ListedProject }) => {
  const t = useTranslations('projects.processTab');
  const summary = useProjectProposalSummary(project);
  const { location } = project;
  let place: string | null = null;

  if (!location) {
    place = t('noLocationSet');
  } else if (location.address) {
    place = location.address;
  }

  const parts = [...(place ? [place] : []), ...summary];

  if (parts.length === 0) {
    return null;
  }

  return (
    <p
      dir="auto"
      className="truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
    >
      {parts.map((part, index) => (
        <Fragment key={part}>
          {index > 0 ? ' · ' : null}
          <bdi>{part}</bdi>
        </Fragment>
      ))}
    </p>
  );
};
