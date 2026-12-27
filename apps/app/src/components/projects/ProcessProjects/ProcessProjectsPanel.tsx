'use client';

import { trpc } from '@op/api/client';
import type { ListedProject } from '@op/api/encoders';
import {
  ARCHIVED_PROJECT_STATUS,
  DROPPED_PROJECT_STATUS,
  PAGE_LIMIT,
  type ProjectListOrder,
  type ProjectPhaseStatus,
  type ProjectStatus,
  nextCursor,
} from '@op/common/client';
import { useInfiniteScroll } from '@op/hooks';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { Header2 } from '@op/sense/Header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@op/sense/Select';
import { StatusDot } from '@op/sense/StatusDot';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@op/sense/Table';
import { ToggleGroup, ToggleGroupItem } from '@op/sense/ToggleGroup';
import {
  type MouseEvent,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react';
import {
  LuBuilding2,
  LuEllipsis,
  LuFolder,
  LuList,
  LuMap,
  LuPencil,
  LuTriangleAlert,
} from 'react-icons/lu';

import { Link, useRouter, useTranslations } from '@/lib/i18n';

import { ProjectPhasesDialog } from '../ProjectPhases/ProjectPhasesDialog';
import { ProjectStatusFilter } from '../ProjectsList/ProjectStatusFilter';
import { ProjectStatusLabel } from '../ProjectsList/ProjectStatusLabel';
import { getProjectPath, getProjectUpdatesPath } from '../paths';
import { useProjectDates } from '../projectDates';
import { getProjectStatusDot, useProjectStatusLabel } from '../projectStatus';
import { ProcessProjectStewards } from './ProcessProjectStewards';
import { ProcessProjectStewardsDialog } from './ProcessProjectStewardsDialog';
import { ProcessProjectsMap } from './ProcessProjectsMap';
import {
  trackProcessProjectStewardsOpened,
  trackProcessProjectsFiltered,
  trackProcessProjectsSorted,
  trackProcessProjectsViewChanged,
} from './processProjectsAnalytics';
import {
  PROCESS_PROJECTS_VIEWS,
  type ProcessProjectsView,
  useProcessProjectsView,
} from './processProjectsView';
import { useProjectProposalSummary } from './useProjectProposalSummary';

interface ProcessProjectsPanelProps {
  instanceId: string;
  isAdmin: boolean;
}

/** The orders the tab offers, first the default. */
const PROCESS_PROJECTS_ORDERS = [
  'nextUpdateDue',
  'lastUpdated',
  'status',
  'name',
] as const satisfies ProjectListOrder[];

type ProcessProjectsOrder = (typeof PROCESS_PROJECTS_ORDERS)[number];

const SORT_LABEL_KEYS = {
  nextUpdateDue: 'sortNextUpdateOption',
  lastUpdated: 'sortLastUpdatedOption',
  status: 'sortStatusOption',
  name: 'sortNameOption',
} as const satisfies Record<ProcessProjectsOrder, string>;

const ALL = 'all';

type ProcessProjectsFilters = {
  status: ProjectStatus | null;
  stewardProfileId: string | null;
  orderBy: ProcessProjectsOrder;
  onStatusChange: (statusId: string | null) => void;
  onStewardChange: (stewardProfileId: string | null) => void;
  onOrderChange: (orderBy: ProcessProjectsOrder) => void;
};

type ProjectStatusCount = {
  projectCount: number;
  onHoldProjectCount: number;
  overdueProjectCount: number;
};

const ARCHIVED_STATUS: ProjectStatus = {
  id: ARCHIVED_PROJECT_STATUS,
  label: null,
  kind: ARCHIVED_PROJECT_STATUS,
  color: null,
};

const DROPPED_STATUS: ProjectStatus = {
  id: DROPPED_PROJECT_STATUS,
  label: null,
  kind: DROPPED_PROJECT_STATUS,
  color: null,
};

/**
 * The projects of one decision process: a status rollup, a toolbar and a
 * table. Parts that need data the process does not have yet are static.
 */
export const ProcessProjectsPanel = ({
  instanceId,
  processName,
  isAdmin,
}: ProcessProjectsPanelProps & { processName: string }) => {
  const [{ phases }] = trpc.projects.getPhases.useSuspenseQuery({
    processInstanceId: instanceId,
  });
  const [statusId, setStatusId] = useState<string | null>(null);
  const [stewardProfileId, setStewardProfileId] = useState<string | null>(null);
  const [orderBy, setOrderBy] = useState<ProcessProjectsOrder>(
    PROCESS_PROJECTS_ORDERS[0],
  );
  const [, startTransition] = useTransition();
  // The counts follow the steward filter, not the status filter, so each
  // phase keeps its number while another phase is selected.
  const [{ items: statusCounts }] =
    trpc.projects.getStatusCounts.useSuspenseQuery({
      processInstanceIds: [instanceId],
      stewardProfileId: stewardProfileId ?? undefined,
    });
  const countsByStatus = new Map(
    statusCounts.map((statusCount) => [statusCount.status, statusCount]),
  );
  // Dropped and archived are filters only while a project has them. The
  // rollup counts dropped beside on hold, since neither is a phase.
  const archivedStatuses = countsByStatus.has(ARCHIVED_STATUS.id)
    ? [ARCHIVED_STATUS]
    : [];
  const droppedStatuses = countsByStatus.has(DROPPED_STATUS.id)
    ? [DROPPED_STATUS]
    : [];
  const statuses: ProjectStatus[] = [
    ...phases,
    ...droppedStatuses,
    ...archivedStatuses,
  ];
  // A phase the editor removed is no longer a filter.
  const status = statuses.find(({ id }) => id === statusId) ?? null;

  // A transition keeps the current rows on screen while the next ones load.
  const filters: ProcessProjectsFilters = {
    status,
    stewardProfileId,
    orderBy,
    onStatusChange: (nextStatusId) =>
      startTransition(() => setStatusId(nextStatusId)),
    onStewardChange: (nextStewardProfileId) => {
      trackProcessProjectsFiltered({
        processInstanceId: instanceId,
        stewardProfileId: nextStewardProfileId,
      });
      startTransition(() => setStewardProfileId(nextStewardProfileId));
    },
    onOrderChange: (nextOrderBy) => {
      trackProcessProjectsSorted({
        processInstanceId: instanceId,
        orderBy: nextOrderBy,
      });
      startTransition(() => setOrderBy(nextOrderBy));
    },
  };

  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-4">
      <ProcessProjectsRollup
        instanceId={instanceId}
        processName={processName}
        phases={phases}
        statuses={[...phases, ...archivedStatuses]}
        countsByStatus={countsByStatus}
        status={status}
        onStatusChange={filters.onStatusChange}
        isAdmin={isAdmin}
      />
      <ProcessProjectsResults
        instanceId={instanceId}
        processName={processName}
        isAdmin={isAdmin}
        statuses={statuses}
        filters={filters}
      />
    </div>
  );
};

const ProcessProjectsResults = ({
  instanceId,
  processName,
  isAdmin,
  statuses,
  filters,
}: ProcessProjectsPanelProps & {
  processName: string;
  statuses: ProjectStatus[];
  filters: ProcessProjectsFilters;
}) => {
  const t = useTranslations('projects.processTab');
  const tList = useTranslations('projects.list');
  const tCommon = useTranslations();
  const { status, stewardProfileId, orderBy } = filters;
  const { view, setView, focusedProjectSlug, setFocusedProjectSlug } =
    useProcessProjectsView();
  const [
    { pages },
    { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError },
  ] = trpc.projects.list.useSuspenseInfiniteQuery(
    {
      limit: PAGE_LIMIT.md,
      processInstanceIds: [instanceId],
      statuses: status ? [status.id] : undefined,
      stewardProfileId: stewardProfileId ?? undefined,
      orderBy,
    },
    { getNextPageParam: nextCursor },
  );
  const { ref, shouldShowTrigger } = useInfiniteScroll(fetchNextPage, {
    hasNextPage,
    isFetchingNextPage,
    enabled: !isFetchNextPageError,
  });

  // The same read as the tab's number, so the title counts every project.
  const { data: processProjects } = trpc.projects.listByProposals.useQuery({
    processInstanceId: instanceId,
    proposalIds: [],
  });

  // Stable between renders, so the map fits its pins only when they change.
  const projects = useMemo(() => pages.flatMap((page) => page.items), [pages]);
  const projectCount = processProjects?.processProjectCount;
  const isFiltered = status !== null || stewardProfileId !== null;
  const shownCount = pages[0]?.total ?? projects.length;
  let title = t('count', { count: projects.length });

  if (projectCount != null) {
    title = t('count', { count: projectCount });
  } else if (hasNextPage) {
    title = t('countAtLeast', { count: projects.length });
  }

  if (projects.length === 0 && !isFiltered) {
    return <ProcessProjectsEmptyState />;
  }

  return (
    <div className="flex flex-col gap-4">
      <ProcessProjectsToolbar
        instanceId={instanceId}
        title={title}
        shownCount={
          isFiltered && shownCount !== projectCount ? shownCount : null
        }
        statuses={statuses}
        filters={filters}
        view={view}
        onViewChange={(nextView) => {
          trackProcessProjectsViewChanged({
            processInstanceId: instanceId,
            view: nextView,
          });
          setView(nextView);
        }}
      />
      <ProcessProjectsResultsView
        instanceId={instanceId}
        processName={processName}
        projects={projects}
        isAdmin={isAdmin}
        view={view}
        focusedProjectSlug={focusedProjectSlug}
        onFocusedProjectChange={setFocusedProjectSlug}
      />
      <div aria-live="polite">
        {isFetchNextPageError ? (
          <div className="flex items-center justify-center gap-3 py-4">
            <p className="text-sm text-muted-foreground">
              {tList('loadMoreError')}
            </p>
            <Button variant="outline" size="sm" onClick={() => fetchNextPage()}>
              {tCommon('Try again')}
            </Button>
          </div>
        ) : (
          <p className="sr-only">
            {isFetchingNextPage ? tList('loadingMore') : null}
          </p>
        )}
      </div>
      {shouldShowTrigger ? <div ref={ref} /> : null}
    </div>
  );
};

const ProcessProjectsResultsView = ({
  instanceId,
  processName,
  projects,
  isAdmin,
  view,
  focusedProjectSlug,
  onFocusedProjectChange,
}: {
  instanceId: string;
  processName: string;
  projects: ListedProject[];
  isAdmin: boolean;
  view: ProcessProjectsView;
  focusedProjectSlug: string | null;
  onFocusedProjectChange: (slug: string | null) => void;
}) => {
  if (projects.length === 0) {
    return <ProcessProjectsNoMatchEmptyState />;
  }

  if (view === 'map') {
    return (
      <ProcessProjectsMap
        instanceId={instanceId}
        processName={processName}
        projects={projects}
        focusedProjectSlug={focusedProjectSlug}
        onFocusedProjectChange={onFocusedProjectChange}
      />
    );
  }

  return (
    <ProcessProjectsTable
      instanceId={instanceId}
      projects={projects}
      isAdmin={isAdmin}
    />
  );
};

/**
 * One filter per status of the process with how many projects have it, how
 * many are on hold and how many are dropped, and, for an admin, the phases
 * editor. The overdue total is not built yet.
 */
const ProcessProjectsRollup = ({
  instanceId,
  processName,
  phases,
  statuses,
  countsByStatus,
  status,
  onStatusChange,
  isAdmin,
}: {
  instanceId: string;
  processName: string;
  phases: ProjectPhaseStatus[];
  statuses: ProjectStatus[];
  countsByStatus: Map<string, ProjectStatusCount>;
  status: ProjectStatus | null;
  onStatusChange: (statusId: string | null) => void;
  isAdmin: boolean;
}) => {
  const t = useTranslations('projects.processTab');
  const getStatusLabel = useProjectStatusLabel();
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  // The editor counts every project at a phase, whatever the steward filter.
  const [{ items: phaseCounts }] =
    trpc.projects.getStatusCounts.useSuspenseQuery({
      processInstanceIds: [instanceId],
    });
  const projectCountsByPhaseId = new Map(
    phaseCounts.map(({ status, projectCount }) => [status, projectCount]),
  );
  const onHoldCount = [...countsByStatus.values()].reduce(
    (total, { onHoldProjectCount }) => total + onHoldProjectCount,
    0,
  );
  const droppedCount = countsByStatus.get(DROPPED_STATUS.id)?.projectCount ?? 0;
  const overdueCount = [...countsByStatus.values()].reduce(
    (total, { overdueProjectCount }) => total + overdueProjectCount,
    0,
  );

  return (
    <div
      role="group"
      aria-label={t('rollupLabel')}
      className="flex flex-wrap items-center gap-x-3 gap-y-2"
    >
      {statuses.map((rollupStatus) => (
        <Button
          key={rollupStatus.id}
          variant="ghost"
          size="sm"
          aria-pressed={status?.id === rollupStatus.id}
          className="text-muted-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground"
          onClick={() =>
            onStatusChange(
              status?.id === rollupStatus.id ? null : rollupStatus.id,
            )
          }
        >
          <StatusDot {...getProjectStatusDot({ status: rollupStatus })}>
            {t.rich('statusCount', {
              count: countsByStatus.get(rollupStatus.id)?.projectCount ?? 0,
              label: getStatusLabel(rollupStatus),
              strong: (chunks) => (
                <span className="font-strong text-foreground">{chunks}</span>
              ),
              status: (chunks) => <bdi>{chunks}</bdi>,
            })}
          </StatusDot>
        </Button>
      ))}
      {onHoldCount > 0 ? (
        <StatusDot
          intent="warning"
          className="px-3 text-sm text-muted-foreground"
        >
          {t.rich('onHoldCount', {
            count: onHoldCount,
            strong: (chunks) => (
              <span className="font-strong text-foreground">{chunks}</span>
            ),
          })}
        </StatusDot>
      ) : null}
      {droppedCount > 0 ? (
        <StatusDot
          {...getProjectStatusDot({ status: DROPPED_STATUS })}
          className="px-3 text-sm text-muted-foreground"
        >
          {t.rich('droppedCount', {
            count: droppedCount,
            strong: (chunks) => (
              <span className="font-strong text-foreground">{chunks}</span>
            ),
          })}
        </StatusDot>
      ) : null}
      {overdueCount > 0 ? (
        <span className="flex items-center gap-1.5 px-3 text-sm text-muted-foreground">
          <LuTriangleAlert aria-hidden className="size-4 text-destructive" />
          <span>
            {t.rich('overdueCount', {
              count: overdueCount,
              strong: (chunks) => (
                <span className="font-strong text-foreground">{chunks}</span>
              ),
            })}
          </span>
        </span>
      ) : null}
      {isAdmin ? (
        <>
          <Button
            ref={editButton}
            variant="ghost"
            size="sm"
            className="ms-auto text-muted-foreground"
            onClick={() => setIsEditorOpen(true)}
          >
            <LuPencil aria-hidden data-icon="inline-start" />
            {t('editPhasesAction')}
          </Button>
          <ProjectPhasesDialog
            processInstanceId={instanceId}
            processName={processName}
            phases={phases}
            projectCountsByPhaseId={projectCountsByPhaseId}
            isOpen={isEditorOpen}
            onOpenChange={setIsEditorOpen}
            finalFocus={editButton}
          />
        </>
      ) : null}
    </div>
  );
};

const ProcessProjectsToolbar = ({
  instanceId,
  title,
  shownCount,
  statuses,
  filters,
  view,
  onViewChange,
}: {
  instanceId: string;
  title: string;
  /** How many projects the filters show. Null when they hide none. */
  shownCount: number | null;
  statuses: ProjectStatus[];
  filters: ProcessProjectsFilters;
  view: ProcessProjectsView;
  onViewChange: (view: ProcessProjectsView) => void;
}) => {
  const t = useTranslations('projects.processTab');
  const tList = useTranslations('projects.list');
  const getStatusLabel = useProjectStatusLabel();
  const { status, onStatusChange, orderBy, onOrderChange } = filters;
  const sortItems = PROCESS_PROJECTS_ORDERS.map((order) => ({
    value: order,
    label: t(SORT_LABEL_KEYS[order]),
  }));

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-baseline gap-2">
        <Header2 className="text-title font-normal">{title}</Header2>
        <span aria-live="polite" className="text-sm text-muted-foreground">
          {shownCount !== null ? t('shownCount', { count: shownCount }) : null}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <ProjectStatusFilter
          statuses={[
            { id: ALL, label: tList('allStatusesOption') },
            ...statuses.map((option) => ({
              id: option.id,
              label: getStatusLabel(option),
            })),
          ]}
          value={status?.id ?? ALL}
          onChange={(statusId) =>
            onStatusChange(statusId === ALL ? null : statusId)
          }
        />
        <ProcessProjectsStewardFilter
          instanceId={instanceId}
          value={filters.stewardProfileId}
          onChange={filters.onStewardChange}
        />
        {view === 'list' ? (
          <Select
            items={sortItems}
            value={orderBy}
            onValueChange={(value) => {
              const order = PROCESS_PROJECTS_ORDERS.find(
                (option) => option === value,
              );
              if (order) {
                onOrderChange(order);
              }
            }}
          >
            <SelectTrigger aria-label={t('sortLabel')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {sortItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <ToggleGroup
          value={[view]}
          onValueChange={(groupValue) => {
            const nextView = PROCESS_PROJECTS_VIEWS.find(
              (option) => option !== view && groupValue.includes(option),
            );
            if (nextView) {
              onViewChange(nextView);
            }
          }}
          variant="outline"
          size="icon"
          spacing={0}
          aria-label={t('viewLabel')}
        >
          <ToggleGroupItem value="list" aria-label={t('listViewOption')}>
            <LuList aria-hidden />
          </ToggleGroupItem>
          <ToggleGroupItem value="map" aria-label={t('mapViewOption')}>
            <LuMap aria-hidden />
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
    </div>
  );
};

/**
 * The organizations that steward a project of the process, A to Z. Scrolling
 * to the end of the options loads the next page.
 */
const ProcessProjectsStewardFilter = ({
  instanceId,
  value,
  onChange,
}: {
  instanceId: string;
  value: string | null;
  onChange: (stewardProfileId: string | null) => void;
}) => {
  const t = useTranslations('projects.processTab');
  const [
    { pages },
    { fetchNextPage, hasNextPage, isFetchingNextPage, isFetchNextPageError },
  ] = trpc.projects.listStewards.useSuspenseInfiniteQuery(
    { limit: PAGE_LIMIT.lg, processInstanceIds: [instanceId] },
    { getNextPageParam: nextCursor },
  );
  const { ref, shouldShowTrigger } = useInfiniteScroll(fetchNextPage, {
    hasNextPage,
    isFetchingNextPage,
    enabled: !isFetchNextPageError,
  });
  const items = [
    { value: ALL, label: t('allStewardsOption') },
    ...pages
      .flatMap((page) => page.items)
      .map((steward) => ({ value: steward.id, label: steward.name })),
  ];

  return (
    <Select
      items={items}
      value={value ?? ALL}
      onValueChange={(stewardProfileId) => {
        if (stewardProfileId) {
          onChange(stewardProfileId === ALL ? null : stewardProfileId);
        }
      }}
    >
      <SelectTrigger aria-label={t('stewardFilterLabel')}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            <bdi>{item.label}</bdi>
          </SelectItem>
        ))}
        {shouldShowTrigger ? <div ref={ref} /> : null}
      </SelectContent>
    </Select>
  );
};

const ProcessProjectsTable = ({
  instanceId,
  projects,
  isAdmin,
}: {
  instanceId: string;
  projects: ListedProject[];
  isAdmin: boolean;
}) => {
  const t = useTranslations('projects.processTab');
  const router = useRouter();

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="ps-0">{t('projectColumn')}</TableHead>
          <TableHead className="max-sm:hidden">{t('stewardsColumn')}</TableHead>
          <TableHead>{t('statusColumn')}</TableHead>
          <TableHead className="max-md:hidden">
            {t('lastUpdatedColumn')}
          </TableHead>
          <TableHead className="last:pe-0 max-sm:whitespace-normal">
            {t('nextUpdateColumn')}
          </TableHead>
          {isAdmin ? (
            <TableHead className="w-11 pe-0">
              <span className="sr-only">{t('actionsColumn')}</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {projects.map((project) => (
          <ProcessProjectRow
            key={project.id}
            instanceId={instanceId}
            project={project}
            isAdmin={isAdmin}
            onOpen={() => router.push(getProjectPath(project.slug))}
          />
        ))}
      </TableBody>
    </Table>
  );
};

// The title is the link; a click anywhere else on the row opens the project too.
const ProcessProjectRow = ({
  instanceId,
  project,
  isAdmin,
  onOpen,
}: {
  instanceId: string;
  project: ListedProject;
  isAdmin: boolean;
  onOpen: () => void;
}) => {
  const t = useTranslations('projects.list');
  const { formatDate } = useProjectDates();

  const openFromRow = (event: MouseEvent<HTMLTableRowElement>) => {
    // A click in the row's dialog bubbles here through the portal.
    if (
      !(event.target instanceof Element) ||
      !event.currentTarget.contains(event.target) ||
      event.target.closest('a, button, [role="menu"]')
    ) {
      return;
    }
    onOpen();
  };

  return (
    <TableRow className="cursor-pointer" onClick={openFromRow}>
      <TableCell className="max-w-0 min-w-28 ps-0 sm:w-2/5 sm:min-w-40">
        <Link
          href={getProjectPath(project.slug)}
          dir="auto"
          className="block truncate font-strong text-foreground ltr:text-left rtl:text-right"
        >
          {project.name}
        </Link>
        <ProcessProjectRowDetail project={project} />
      </TableCell>
      <TableCell className="max-w-0 max-sm:hidden sm:w-3/10">
        <ProcessProjectStewards stewards={project.stewards} />
      </TableCell>
      <TableCell>
        <ProjectStatusLabel status={project.status} onHold={project.onHold} />
      </TableCell>
      <TableCell className="max-md:hidden">
        {project.lastUpdatedAt ? (
          formatDate(project.lastUpdatedAt)
        ) : (
          <span className="text-muted-foreground">{t('noUpdatesYet')}</span>
        )}
      </TableCell>
      <TableCell className="last:pe-0 max-sm:whitespace-normal">
        <ProcessProjectNextUpdate project={project} />
      </TableCell>
      {isAdmin ? (
        <TableCell className="pe-0 text-end">
          <ProcessProjectActions
            instanceId={instanceId}
            project={project}
            onOpen={onOpen}
          />
        </TableCell>
      ) : null}
    </TableRow>
  );
};

/** Under the title: the proposal count of a combined project, else "{category} · {amount}". */
const ProcessProjectRowDetail = ({ project }: { project: ListedProject }) => {
  const t = useTranslations('projects.list');
  const summary = useProjectProposalSummary(project);
  let detail: string | null = null;

  if (project.proposalCount > 1) {
    detail = t('proposalCount', { count: project.proposalCount });
  } else if (summary.length > 0) {
    detail = summary.join(' · ');
  }

  return detail ? (
    <bdi className="block truncate text-sm text-muted-foreground">{detail}</bdi>
  ) : null;
};

/**
 * When the next update is due, or that it is overdue. A project that owes
 * none says why: done, dropped, archived, or no set cadence.
 */
const ProcessProjectNextUpdate = ({ project }: { project: ListedProject }) => {
  const t = useTranslations('projects.processTab');
  const tPage = useTranslations('projects.page');
  const tCommon = useTranslations();
  const getStatusLabel = useProjectStatusLabel();
  const { formatDay } = useProjectDates();
  const { status, nextUpdateDueOn } = project;

  if (nextUpdateDueOn && project.isUpdateOverdue) {
    return (
      <span className="inline-flex items-center gap-1.5 text-destructive">
        <LuTriangleAlert aria-hidden className="size-4 shrink-0" />
        <span>
          {t('nextUpdateOverdue', { date: formatDay(nextUpdateDueOn) })}
        </span>
      </span>
    );
  }

  if (nextUpdateDueOn) {
    return formatDay(nextUpdateDueOn);
  }

  let reason = tPage('noSetCadence');
  if (status.kind === 'complete') {
    reason = tCommon('Done');
  } else if (status.kind === 'dropped' || status.kind === 'archived') {
    reason = getStatusLabel(status);
  }

  return (
    <span className="text-muted-foreground">
      <bdi>{reason}</bdi>
    </span>
  );
};

/**
 * The row menu. Post an update and Change stewards show only when the caller
 * may do them, which the list does not say, so the project loads when the
 * menu opens.
 */
const ProcessProjectActions = ({
  instanceId,
  project,
  onOpen,
}: {
  instanceId: string;
  project: ListedProject;
  onOpen: () => void;
}) => {
  const t = useTranslations('projects.processTab');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isStewardsDialogOpen, setIsStewardsDialogOpen] = useState(false);
  const { data: projectWithAccess, isPending: isAccessPending } =
    trpc.projects.get.useQuery(
      { slug: project.slug },
      { enabled: isMenuOpen || isStewardsDialogOpen },
    );
  const canChangeStewards = projectWithAccess?.access.admin === true;
  const canPostUpdate =
    projectWithAccess?.access.update === true &&
    projectWithAccess.updateAuthorProfileIds.length > 0;

  const openStewardsDialog = () => {
    trackProcessProjectStewardsOpened({
      processInstanceId: instanceId,
      projectId: project.id,
    });
    setIsStewardsDialogOpen(true);
  };

  return (
    <>
      <DropdownMenu open={isMenuOpen} onOpenChange={setIsMenuOpen}>
        <DropdownMenuTrigger
          ref={triggerRef}
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('moreActionsLabel', { name: project.name })}
            />
          }
        >
          <LuEllipsis aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuItem onClick={onOpen}>
            <LuFolder aria-hidden />
            {t('openProjectAction')}
          </DropdownMenuItem>
          {canPostUpdate ? (
            <DropdownMenuLinkItem
              render={<Link href={getProjectUpdatesPath(project.slug)} />}
            >
              <LuPencil aria-hidden />
              {t('postUpdateAction')}
            </DropdownMenuLinkItem>
          ) : null}
          {canChangeStewards || isAccessPending ? (
            <DropdownMenuItem
              disabled={!canChangeStewards}
              onClick={openStewardsDialog}
            >
              <LuBuilding2 aria-hidden />
              {t('changeStewardsAction')}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <ProcessProjectStewardsDialog
        project={project}
        isOpen={isStewardsDialogOpen}
        onOpenChange={setIsStewardsDialogOpen}
        finalFocus={triggerRef}
      />
    </>
  );
};

/** The process has no project yet. Projects come from its selected proposals. */
const ProcessProjectsEmptyState = () => {
  const t = useTranslations('projects.processTab');
  const tList = useTranslations('projects.list');
  const tDecisions = useTranslations('decisions');

  return (
    <Empty className="pt-8">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuFolder aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h2 />}>{tList('emptyTitle')}</EmptyTitle>
        <EmptyDescription>
          {t('emptyDescription', {
            tab: tDecisions('review.selectedProposalsHeading'),
          })}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
};

/** The filters hide every project of the process. */
const ProcessProjectsNoMatchEmptyState = () => {
  const t = useTranslations('projects.processTab');
  const tList = useTranslations('projects.list');

  return (
    <Empty className="pt-8">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <LuFolder aria-hidden />
        </EmptyMedia>
        <EmptyTitle render={<h2 />}>{tList('noMatchTitle')}</EmptyTitle>
        <EmptyDescription>{t('noMatchDescription')}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
};
