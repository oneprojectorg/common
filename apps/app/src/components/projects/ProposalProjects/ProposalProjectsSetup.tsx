'use client';

import { APIErrorBoundary } from '@/utils/APIErrorBoundary';
import { useRequiredUser } from '@/utils/UserProvider';
import { isolateBidi } from '@/utils/isolateBidi';
import { trpc } from '@op/api/client';
import type { Project } from '@op/api/encoders';
import {
  type LocationData,
  PROJECT_DESCRIPTION_MAX_LENGTH,
  PROJECT_NAME_MAX_LENGTH,
} from '@op/common/client';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import { Dialog, DialogContent, DialogTitle } from '@op/sense/Dialog';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@op/sense/Empty';
import { Field, FieldDescription, FieldLabel } from '@op/sense/Field';
import { Header2 } from '@op/sense/Header';
import { Input } from '@op/sense/Input';
import { Progress } from '@op/sense/Progress';
import { Skeleton } from '@op/sense/Skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@op/sense/Table';
import { Textarea } from '@op/sense/Textarea';
import { toast } from '@op/sense/Toast';
import { useMutation } from '@tanstack/react-query';
import { type FormEvent, type ReactNode, Suspense, useState } from 'react';
import { LuArrowRight, LuFolder, LuMapPin, LuX } from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { RESULTS_TAB_PARAM } from '@/components/decisions/DecisionResultsTabs';
import { getHttpStatus } from '@/components/decisions/DevelopProposals/getHttpStatus';

import {
  type ProjectSteward,
  ProjectStewardsField,
} from '../CreateProjectWizard/ProjectStewardsField';
import { ProjectVisibilityField } from '../CreateProjectWizard/ProjectVisibilityField';
import {
  getDefaultStewardOrganization,
  getProjectSteward,
  getStewardOrganizations,
} from '../CreateProjectWizard/getStewardOrganizations';
import { trackProjectCreateStewardAdded } from '../CreateProjectWizard/projectAnalytics';
import { PROCESS_PROJECTS_TAB } from '../ProcessProjects/processProjectsView';
import { ProjectPhasesGroup } from '../ProjectPhases/ProjectPhasesGroup';
import { UpdateCadenceField } from '../UpdateCadence/UpdateCadenceField';
import {
  DEFAULT_UPDATE_CADENCE_STATE,
  getUpdateCadenceInput,
} from '../UpdateCadence/updateCadence';
import { trackUpdateCadencePickerOpened } from '../UpdateCadence/updateCadenceAnalytics';
import { useNotBuiltYet } from '../notBuiltYet';
import { getProjectPath } from '../paths';
import {
  CombinedProjectLocation,
  ELSEWHERE_CHOICE,
  getProposalPlaces,
} from './CombinedProjectLocation';
import type { ProposalProjectsMode } from './proposalProjectsAnalytics';
import {
  type ProjectSourceProposal,
  type ProposalRow,
  getProposalRow,
} from './proposalRows';

const HTTP_STATUS_FORBIDDEN = 403;
const COMBINED_NAME_INPUT_ID = 'combined-project-name';
const COMBINED_DESCRIPTION_INPUT_ID = 'combined-project-description';
const LOCATION_GROUP_ID = 'proposal-projects-location';

type ProposalProjectsSetupProps = {
  instanceId: string;
  /** `separate` makes one project per proposal; `combined` makes one for all. */
  mode: ProposalProjectsMode;
  proposals: ProjectSourceProposal[];
  onClose: () => void;
  /** Called once the projects exist, before the setup closes. */
  onCreated: () => void;
};

/**
 * The full-screen setup that makes projects from the proposals picked on the
 * results page: one each, or one combined project.
 */
export function ProposalProjectsSetup(props: ProposalProjectsSetupProps) {
  const t = useTranslations('projects.bulkCreate');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const count = props.proposals.length;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isSubmitting) {
          props.onClose();
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-label={
          props.mode === 'combined'
            ? t('combineTitle', { count })
            : t('title', { count })
        }
        className="bg-muted sm:inset-0 sm:max-h-none sm:max-w-none sm:translate-x-0 sm:translate-y-0 sm:rounded-none sm:border-0"
      >
        <APIErrorBoundary
          fallbacks={{
            default: () => <SetupUnavailable onClose={props.onClose} />,
          }}
        >
          <Suspense
            fallback={<Skeleton className="h-dvh w-full rounded-none" />}
          >
            <SetupContent
              {...props}
              isSubmitting={isSubmitting}
              onSubmittingChange={setIsSubmitting}
            />
          </Suspense>
        </APIErrorBoundary>
      </DialogContent>
    </Dialog>
  );
}

function SetupContent({
  instanceId,
  mode,
  proposals,
  onClose,
  onCreated,
  isSubmitting,
  onSubmittingChange,
}: ProposalProjectsSetupProps & {
  isSubmitting: boolean;
  onSubmittingChange: (isSubmitting: boolean) => void;
}) {
  const t = useTranslations('projects.bulkCreate');
  const tWizard = useTranslations('projects.createWizard');
  const tProposal = useTranslations('projects.fromProposal');
  const tShared = useTranslations();
  const router = useRouter();
  const pathname = usePathname();
  const utils = trpc.useUtils();
  const showNotBuiltYet = useNotBuiltYet();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [updateCadence, setUpdateCadence] = useState(
    DEFAULT_UPDATE_CADENCE_STATE,
  );
  // The steward and the process are the same for every picked proposal. The
  // read takes them all, for the followers and the submitting organizations.
  const [prefill] = trpc.projects.getProposalPrefill.useSuspenseQuery({
    processInstanceId: instanceId,
    proposalIds: proposals.map(({ id }) => id),
  });
  const count = proposals.length;
  const submitterOrganizationNames = new Map(
    prefill.submitterOrganizations.map(({ proposalId, organization }) => [
      proposalId,
      organization.name,
    ]),
  );
  const rows = proposals.map((proposal) =>
    getProposalRow({
      proposal,
      submitterOrganizationName: submitterOrganizationNames.get(proposal.id),
      untitled: tShared('decisions.proposals.untitledProposal'),
    }),
  );
  const isCombined = mode === 'combined';
  const isNameEmpty = name.trim() === '';
  const places = isCombined
    ? getProposalPlaces({
        proposals,
        titles: new Map(rows.map(({ id, title }) => [id, title])),
      })
    : [];
  // The first proposal's place is checked to start with, as the prototype does.
  const [locationChoice, setLocationChoice] = useState<string | null>(
    places[0]?.key ?? null,
  );
  const [elsewhereLocation, setElsewhereLocation] =
    useState<LocationData | null>(null);
  const combinedLocation =
    locationChoice === ELSEWHERE_CHOICE
      ? elsewhereLocation
      : (places.find(({ key }) => key === locationChoice)?.location ?? null);

  const { user } = useRequiredUser();
  const processSteward = prefill.steward
    ? getProjectSteward(prefill.steward)
    : null;
  // A process a person runs has no organization to steward its projects, so
  // the person picks among the organizations they may create in.
  const stewards = processSteward
    ? [processSteward]
    : getStewardOrganizations(user);
  const defaultSteward = getDefaultStewardOrganization({
    stewards,
    currentProfileId: user.currentProfileId,
  });
  const [chosenStewardProfileIds, setChosenStewardProfileIds] = useState<
    string[]
  >(defaultSteward ? [defaultSteward.id] : []);
  const [askedStewards, setAskedStewards] = useState<ProjectSteward[]>([]);
  const suggestionsByProposal = new Map(
    prefill.submitterOrganizations.flatMap(({ proposalId, organization }) =>
      organization.id === processSteward?.id
        ? []
        : [[proposalId, getProjectSteward(organization)]],
    ),
  );
  const combinedSuggestions = [
    ...new Map(
      [...suggestionsByProposal.values()].map((steward) => [
        steward.id,
        steward,
      ]),
    ).values(),
  ];
  // The proposals whose submitting organization co-stewards its own project.
  const [coStewardProposalIds, setCoStewardProposalIds] = useState<Set<string>>(
    () => new Set(),
  );
  const sharedStewardProfileIds = [
    ...new Set([
      ...chosenStewardProfileIds,
      ...askedStewards.map(({ id }) => id),
    ]),
  ];

  const createProjects = useMutation({
    // The server accepts an organization the person may create in and asks
    // any other.
    mutationFn: async () => {
      const { items } = await utils.client.projects.createFromProposals.mutate({
        processInstanceId: instanceId,
        stewardProfileIds: sharedStewardProfileIds,
        updateCadence: getUpdateCadenceInput(updateCadence),
        projects: isCombined
          ? [
              {
                proposalIds: proposals.map(({ id }) => id),
                name: name.trim(),
                description: description.trim(),
                location: combinedLocation,
              },
            ]
          : proposals.map(({ id }) => {
              const coSteward = coStewardProposalIds.has(id)
                ? suggestionsByProposal.get(id)
                : undefined;

              return {
                proposalIds: [id],
                stewardProfileIds: coSteward ? [coSteward.id] : undefined,
              };
            }),
      });

      return items;
    },
    onSuccess: (projects) => {
      void utils.projects.invalidate();
      onCreated();
      onClose();
      showCreatedToast(projects);
    },
    onError: (error) => {
      logger.error('Failed to create projects from proposals', { error });
      toast.error(
        getHttpStatus(error) === HTTP_STATUS_FORBIDDEN
          ? tWizard('createForbiddenError')
          : tWizard('createError'),
      );
    },
    onSettled: () => onSubmittingChange(false),
  });

  // One project opens itself; several open the Projects tab of the process.
  const showCreatedToast = (projects: Project[]) => {
    const [project] = projects;
    const viewProjectsAction = {
      label: t('viewProjectsAction'),
      onClick: () =>
        router.push(
          `${pathname}?${new URLSearchParams({ [RESULTS_TAB_PARAM]: PROCESS_PROJECTS_TAB })}`,
        ),
    };
    const action =
      project && projects.length === 1
        ? {
            label: tProposal('openProjectAction'),
            onClick: () => router.push(getProjectPath(project.slug)),
          }
        : viewProjectsAction;

    toast.success(t('createdTitle', { count: projects.length }), {
      description: isCombined
        ? t('combinedDescription', { count })
        : t('createdDescription', { count: projects.length }),
      action,
    });
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    if (isCombined && isNameEmpty) {
      document.getElementById(COMBINED_NAME_INPUT_ID)?.focus();
      return;
    }

    onSubmittingChange(true);
    createProjects.mutate();
  };

  const stewardField = (
    <ProjectStewardsField
      stewards={stewards}
      stewardProfileIds={chosenStewardProfileIds}
      askedStewards={askedStewards}
      suggestedStewards={isCombined ? combinedSuggestions : undefined}
      suggestionDescription={t('stewardSuggestedCombinedDescription')}
      stewardDescription={
        processSteward
          ? tProposal('stewardRunsDescription', {
              process: isolateBidi(prefill.process.name),
            })
          : undefined
      }
      stewardsHint={processSteward ? tProposal('stewardsHint') : undefined}
      onAdd={(organization, origin) => {
        if (stewards.some(({ id }) => id === organization.id)) {
          setChosenStewardProfileIds((ids) => [...ids, organization.id]);
        } else {
          setAskedStewards((asked) => [...asked, organization]);
        }
        trackProjectCreateStewardAdded({
          stewardProfileId: organization.id,
          origin,
        });
      }}
      onRemove={(stewardProfileId) => {
        setChosenStewardProfileIds((ids) =>
          ids.filter((id) => id !== stewardProfileId),
        );
        setAskedStewards((asked) =>
          asked.filter(({ id }) => id !== stewardProfileId),
        );
      }}
      onInvite={() => showNotBuiltYet('wizard_steward_invite_email')}
      disabled={isSubmitting}
    />
  );

  return (
    <div className="flex min-h-dvh flex-col">
      <Progress
        value={100}
        aria-label={isCombined ? t('combineAction') : t('title', { count })}
        className="shrink-0 **:data-[slot=progress-indicator]:rounded-none *:data-[slot=progress-track]:h-1 *:data-[slot=progress-track]:rounded-none *:data-[slot=progress-track]:bg-accent-border"
      />

      {/* The top bar of the create wizard, without its Back. */}
      <div className="flex h-15 shrink-0 items-center gap-4 border-b bg-background px-4 md:px-8">
        <div className="flex flex-1 basis-0" />
        <div className="flex min-w-0 flex-col text-center">
          <span
            dir="auto"
            className="truncate font-serif text-label font-normal"
          >
            {prefill.process.name}
          </span>
          <span className="truncate text-sm text-muted-foreground">
            {t('selectedProposalCount', { count })}
          </span>
        </div>
        <div className="flex flex-1 basis-0 justify-end">
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {tShared('Exit')}
          </Button>
        </div>
      </div>

      <form
        noValidate
        onSubmit={submit}
        className="mx-auto flex w-full max-w-lg flex-col gap-6 px-4 pt-8 pb-40 sm:px-6"
      >
        <div className="text-start">
          <DialogTitle className="text-headline text-pretty">
            {isCombined ? t('combineTitle', { count }) : t('title', { count })}
          </DialogTitle>
          <p className="mt-2 text-base text-pretty text-muted-foreground">
            {isCombined ? t('combineDescription') : t('description')}
          </p>
        </div>

        {isCombined ? (
          <div className="flex flex-col gap-6">
            <Field>
              <FieldLabel htmlFor={COMBINED_NAME_INPUT_ID}>
                {tWizard('nameLabel')}
              </FieldLabel>
              <Input
                id={COMBINED_NAME_INPUT_ID}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('combinedNamePlaceholder')}
                maxLength={PROJECT_NAME_MAX_LENGTH}
                autoComplete="off"
                autoFocus
                dir="auto"
                readOnly={isSubmitting}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={COMBINED_DESCRIPTION_INPUT_ID}>
                {tWizard('descriptionLabel')}
              </FieldLabel>
              <Textarea
                id={COMBINED_DESCRIPTION_INPUT_ID}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder={tWizard('descriptionPlaceholder')}
                maxLength={PROJECT_DESCRIPTION_MAX_LENGTH}
                readOnly={isSubmitting}
              />
              <FieldDescription>
                {t('combinedDescriptionHint')}
              </FieldDescription>
            </Field>
          </div>
        ) : null}

        <SetupGroup
          id="proposal-projects-proposals"
          title={t('proposalsTitle')}
        >
          <ProposalTable
            rows={rows}
            coStewards={
              isCombined
                ? undefined
                : {
                    suggestionsByProposal,
                    addedProposalIds: coStewardProposalIds,
                    onAdd: (proposalId) => {
                      setCoStewardProposalIds(
                        (ids) => new Set([...ids, proposalId]),
                      );
                      const steward = suggestionsByProposal.get(proposalId);
                      if (steward) {
                        trackProjectCreateStewardAdded({
                          stewardProfileId: steward.id,
                          origin: 'suggestion',
                        });
                      }
                    },
                    onRemove: (proposalId) =>
                      setCoStewardProposalIds(
                        (ids) =>
                          new Set([...ids].filter((id) => id !== proposalId)),
                      ),
                    disabled: isSubmitting,
                  }
            }
          />
          {!isCombined && prefill.steward ? (
            <FieldDescription>
              {suggestionsByProposal.size > 0
                ? t.rich('stewardEachCoStewardHint', {
                    steward: prefill.steward.name,
                    bdi: (chunks) => <bdi>{chunks}</bdi>,
                  })
                : t.rich('stewardEachHint', {
                    steward: prefill.steward.name,
                    bdi: (chunks) => <bdi>{chunks}</bdi>,
                  })}
            </FieldDescription>
          ) : null}
          {isCombined && prefill.followerCount > 0 ? (
            <FieldDescription>{t('combinedFollowersHint')}</FieldDescription>
          ) : null}
        </SetupGroup>

        {isCombined || !processSteward ? (
          <SetupGroup id="proposal-projects-steward" title={t('stewardTitle')}>
            {stewardField}
          </SetupGroup>
        ) : null}

        {isCombined ? (
          <SetupGroup
            id={LOCATION_GROUP_ID}
            title={tWizard('locationGroupTitle')}
          >
            <CombinedProjectLocation
              places={places}
              choice={locationChoice}
              onChoiceChange={setLocationChoice}
              elsewhereLocation={elsewhereLocation}
              onElsewhereLocationChange={setElsewhereLocation}
              labelId={LOCATION_GROUP_ID}
              disabled={isSubmitting}
            />
          </SetupGroup>
        ) : null}

        <SetupGroup
          id="proposal-projects-visibility"
          title={t('visibilityTitle', { count: isCombined ? 1 : count })}
        >
          <ProjectVisibilityField
            visibility="public"
            description={t('visibilityPublicDescription', {
              count: isCombined ? 1 : count,
            })}
            onChangeRequest={() => showNotBuiltYet('wizard_visibility')}
            disabled={isSubmitting}
          />
        </SetupGroup>

        <SetupGroup
          id="proposal-projects-updates"
          title={tWizard('updatesGroupTitle')}
        >
          <UpdateCadenceField
            value={updateCadence}
            onChange={setUpdateCadence}
            today={new Date().toISOString().slice(0, 10)}
            idPrefix="proposal-projects"
            onOpen={() =>
              trackUpdateCadencePickerOpened({
                surface: isCombined ? 'combine' : 'bulk_create',
                processInstanceId: instanceId,
              })
            }
            disabled={isSubmitting}
          />
        </SetupGroup>

        <ProjectPhasesGroup
          processInstanceId={instanceId}
          processName={prefill.process.name}
        />

        {isCombined ? null : (
          <SetupGroup
            id={LOCATION_GROUP_ID}
            title={tWizard('locationGroupTitle')}
          >
            <div className="flex items-center gap-3 rounded-lg border bg-background px-4 py-3 text-base">
              <LuMapPin
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground"
              />
              <p>{t('locationDescription', { count })}</p>
            </div>
          </SetupGroup>
        )}

        <Button
          type="submit"
          loading={isSubmitting}
          disabled={isCombined && isNameEmpty}
          className="w-full"
        >
          {isCombined ? tWizard('submitAction') : t('title', { count })}
          <LuArrowRight className="rtl:-scale-x-100" />
        </Button>
      </form>
    </div>
  );
}

/** The per-row co-steward column of the one-project-per-proposal setup. */
type RowCoStewards = {
  /** The organization that submitted each proposal, when it is not the steward. */
  suggestionsByProposal: Map<string, ProjectSteward>;
  addedProposalIds: Set<string>;
  onAdd: (proposalId: string) => void;
  onRemove: (proposalId: string) => void;
  disabled: boolean;
};

function ProposalTable({
  rows,
  coStewards,
}: {
  rows: ProposalRow[];
  /** Omit for no co-steward column. */
  coStewards?: RowCoStewards;
}) {
  const t = useTranslations('projects.bulkCreate');
  const tShared = useTranslations();
  const hasAmount = rows.some(({ amount }) => amount !== null);
  const hasCoStewards = Boolean(coStewards?.suggestionsByProposal.size);

  return (
    <div className="max-h-96 overflow-y-auto rounded-lg border bg-background shadow-2xs">
      <Table>
        <TableHeader className="sticky top-0 bg-background">
          <TableRow>
            <TableHead className="px-2 sm:px-4">
              {t('proposalColumn')}
            </TableHead>
            {hasAmount ? (
              <TableHead className="w-24 px-2 text-end sm:px-4">
                {tShared('Amount')}
              </TableHead>
            ) : null}
            {hasCoStewards ? (
              <TableHead className="w-40 px-2 sm:w-56 sm:px-4">
                {t('coStewardColumn')}
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="max-w-0 px-2 sm:px-4">
                <div
                  dir="auto"
                  title={row.title}
                  className="truncate text-base ltr:text-left rtl:text-right"
                >
                  {row.title}
                </div>
                {row.description ? (
                  <div
                    dir="auto"
                    title={row.description}
                    className="truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
                  >
                    {row.description}
                  </div>
                ) : null}
              </TableCell>
              {hasAmount ? (
                <TableCell className="w-24 px-2 text-end tabular-nums sm:px-4">
                  {row.amount}
                </TableCell>
              ) : null}
              {coStewards && hasCoStewards ? (
                <TableCell className="w-40 max-w-40 px-2 sm:w-56 sm:max-w-56 sm:px-4">
                  <RowCoSteward row={row} coStewards={coStewards} />
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** The submitting organization of one row, with Add, or as added with Remove. */
function RowCoSteward({
  row,
  coStewards,
}: {
  row: ProposalRow;
  coStewards: RowCoStewards;
}) {
  const t = useTranslations('projects.bulkCreate');
  const tStewards = useTranslations('projects.stewards');
  const tWizard = useTranslations('projects.createWizard');
  const tShared = useTranslations();
  const { user } = useRequiredUser();
  const steward = coStewards.suggestionsByProposal.get(row.id);

  if (!steward) {
    return null;
  }

  const isAdded = coStewards.addedProposalIds.has(row.id);
  const isCreatable = getStewardOrganizations(user).some(
    ({ id }) => id === steward.id,
  );
  let status = t('coStewardSuggestedStatus');
  if (isAdded) {
    status = isCreatable
      ? tWizard('stewardRoleDescription')
      : tWizard('stewardAskedDescription');
  }

  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <div
          dir="auto"
          title={steward.name}
          className="truncate text-sm ltr:text-left rtl:text-right"
        >
          {steward.name}
        </div>
        <div className="text-sm whitespace-normal text-muted-foreground">
          {status}
        </div>
      </div>
      {isAdded ? (
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={coStewards.disabled}
          aria-label={tStewards('removeLabel', { name: steward.name })}
          onClick={() => coStewards.onRemove(row.id)}
        >
          <LuX aria-hidden />
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={coStewards.disabled}
          aria-label={t('coStewardAddLabel', {
            name: steward.name,
            title: row.title,
          })}
          onClick={() => coStewards.onAdd(row.id)}
        >
          {tShared('Add')}
        </Button>
      )}
    </div>
  );
}

function SetupGroup({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <Header2 id={id} className="font-sans text-base font-strong">
        {title}
      </Header2>
      {children}
    </section>
  );
}

function SetupUnavailable({ onClose }: { onClose: () => void }) {
  const t = useTranslations('projects.bulkCreate');
  const tShared = useTranslations();

  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LuFolder aria-hidden />
          </EmptyMedia>
          <EmptyTitle render={<h1 />}>{t('unavailableTitle')}</EmptyTitle>
          <EmptyDescription>{t('unavailableDescription')}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" onClick={onClose}>
            {tShared('Exit')}
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
