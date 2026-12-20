'use client';

import { getPublicUrl } from '@/utils';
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
import { Input } from '@op/sense/Input';
import { Item } from '@op/sense/Item';
import { ProfileAvatar } from '@op/sense/ProfileAvatar';
import { ProfileItem } from '@op/sense/ProfileItem';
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
import { LuArrowRight, LuFolder, LuMapPin } from 'react-icons/lu';

import { usePathname, useRouter, useTranslations } from '@/lib/i18n';

import { RESULTS_TAB_PARAM } from '@/components/decisions/DecisionResultsTabs';
import { getHttpStatus } from '@/components/decisions/DevelopProposals/getHttpStatus';

import {
  type ProjectSteward,
  ProjectStewardsField,
} from '../CreateProjectWizard/ProjectStewardsField';
import { ProjectUpdateCadenceField } from '../CreateProjectWizard/ProjectUpdateCadenceField';
import { ProjectVisibilityField } from '../CreateProjectWizard/ProjectVisibilityField';
import {
  getDefaultStewardOrganization,
  getStewardOrganizations,
} from '../CreateProjectWizard/getStewardOrganizations';
import { PROCESS_PROJECTS_TAB } from '../ProcessProjects/processProjectsView';
import { ProjectPhasesGroup } from '../ProjectPhases/ProjectPhasesGroup';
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
const DEFAULT_CADENCE_MONTHS = 3;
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
  const [isSubmitting, setIsSubmitting] = useState(false);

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
        className="bg-muted sm:inset-0 sm:top-0 sm:left-0 sm:max-h-none sm:max-w-none sm:translate-x-0 sm:translate-y-0 sm:rounded-none sm:border-0"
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
  const count = proposals.length;
  const rows = proposals.map((proposal) =>
    getProposalRow({
      proposal,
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

  // The steward and the process are the same for every picked proposal. The
  // combined project reads them all, to count their followers once each.
  const [prefill] = trpc.projects.getProposalPrefill.useSuspenseQuery({
    processInstanceId: instanceId,
    proposalIds: (isCombined ? proposals : proposals.slice(0, 1)).map(
      ({ id }) => id,
    ),
  });
  const { user } = useRequiredUser();
  // A process a person runs has no organization to steward its projects, so
  // the person picks among the organizations they may create in.
  const creatableStewards = getStewardOrganizations(user);
  const defaultSteward = getDefaultStewardOrganization({
    stewards: creatableStewards,
    currentProfileId: user.currentProfileId,
  });
  const [chosenStewardProfileIds, setChosenStewardProfileIds] = useState<
    string[]
  >(defaultSteward ? [defaultSteward.id] : []);
  const [askedStewards, setAskedStewards] = useState<ProjectSteward[]>([]);
  const isStewardChosen = prefill.steward === null;

  const createProjects = useMutation({
    mutationFn: async () => {
      const { items } = await utils.client.projects.createFromProposals.mutate({
        processInstanceId: instanceId,
        stewardProfileIds: isStewardChosen
          ? chosenStewardProfileIds
          : undefined,
        projects: isCombined
          ? [
              {
                proposalIds: proposals.map(({ id }) => id),
                name: name.trim(),
                description: description.trim(),
                location: combinedLocation,
              },
            ]
          : proposals.map(({ id }) => ({ proposalIds: [id] })),
      });

      await askStewards(items);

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

  // Creating needs the create bits in each steward, so the other
  // organizations are asked once the projects exist. A failed ask must not
  // fail the create.
  const askStewards = async (projects: Project[]) => {
    if (askedStewards.length === 0) {
      return;
    }

    try {
      await Promise.all(
        projects.map((project) =>
          utils.client.projects.addStewards.mutate({
            projectId: project.id,
            stewardProfileIds: askedStewards.map(({ id }) => id),
          }),
        ),
      );
    } catch (error) {
      logger.error('Failed to ask organizations to steward new projects', {
        error,
      });
    }
  };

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
      stewards={creatableStewards}
      stewardProfileIds={chosenStewardProfileIds}
      askedStewards={askedStewards}
      onAdd={(organization) => {
        if (creatableStewards.some(({ id }) => id === organization.id)) {
          setChosenStewardProfileIds((ids) => [...ids, organization.id]);
        } else {
          setAskedStewards((asked) => [...asked, organization]);
        }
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

  const processSteward = prefill.steward ? (
    <Item variant="outline" className="min-h-22 bg-background shadow-2xs">
      <ProfileItem
        avatar={
          <ProfileAvatar
            name={prefill.steward.name}
            src={getPublicUrl(prefill.steward.avatarImage?.name)}
            alt=""
            size="lg"
          />
        }
        title={prefill.steward.name}
        titleClassName="font-normal"
        description={tProposal('stewardRunsDescription', {
          process: isolateBidi(prefill.process.name),
        })}
        descriptionClassName="mt-1.5 text-base whitespace-normal text-foreground"
        className="min-w-0 flex-1"
      />
    </Item>
  ) : null;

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
          <ProposalTable rows={rows} />
          {!isCombined && prefill.steward ? (
            <FieldDescription>
              {t.rich('stewardEachHint', {
                steward: prefill.steward.name,
                bdi: (chunks) => <bdi>{chunks}</bdi>,
              })}
            </FieldDescription>
          ) : null}
          {isCombined && prefill.followerCount > 0 ? (
            <FieldDescription>{t('combinedFollowersHint')}</FieldDescription>
          ) : null}
        </SetupGroup>

        {isStewardChosen ? (
          <SetupGroup id="proposal-projects-steward" title={t('stewardTitle')}>
            {stewardField}
          </SetupGroup>
        ) : null}

        {isCombined && processSteward ? (
          <SetupGroup id="proposal-projects-steward" title={t('stewardTitle')}>
            {processSteward}
            <FieldDescription>{tProposal('stewardsHint')}</FieldDescription>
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
          <ProjectUpdateCadenceField
            cadenceMonths={DEFAULT_CADENCE_MONTHS}
            onChangeRequest={() => showNotBuiltYet('wizard_cadence')}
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

function ProposalTable({ rows }: { rows: ProposalRow[] }) {
  const t = useTranslations('projects.bulkCreate');
  const tShared = useTranslations();
  const hasAmount = rows.some(({ amount }) => amount !== null);

  return (
    <div className="max-h-96 overflow-y-auto rounded-lg border bg-background shadow-2xs">
      <Table>
        <TableHeader className="sticky top-0 bg-background">
          <TableRow>
            <TableHead>{t('proposalColumn')}</TableHead>
            {hasAmount ? (
              <TableHead className="w-24 text-end">
                {tShared('Amount')}
              </TableHead>
            ) : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="max-w-0">
                <div
                  dir="auto"
                  title={row.title}
                  className="truncate text-base ltr:text-left rtl:text-right"
                >
                  {row.title}
                </div>
                {row.categories.length > 0 ? (
                  <div
                    dir="auto"
                    className="truncate text-sm text-muted-foreground ltr:text-left rtl:text-right"
                  >
                    {row.categories.join(', ')}
                  </div>
                ) : null}
              </TableCell>
              {hasAmount ? (
                <TableCell className="w-24 text-end tabular-nums">
                  {row.amount}
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>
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
      <h2 id={id} className="font-sans text-base font-strong">
        {title}
      </h2>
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
