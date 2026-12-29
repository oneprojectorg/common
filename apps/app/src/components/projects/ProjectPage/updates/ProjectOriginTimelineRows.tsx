import { getProfilePath } from '@/utils/getProfilePath';
import type { ProjectWithAccess } from '@op/api/encoders';
import type { ReactNode } from 'react';
import { LuCircleCheck, LuFileText, LuFolder } from 'react-icons/lu';

import { Link, useTranslations } from '@/lib/i18n';

import { decisionProposalHref } from '@/components/decisions/proposalHrefs';

import type { ProjectOrigin } from '../ProjectHistoryCard';
import { ProjectStewardNames } from '../ProjectStewardNames';
import { ProjectTimelineSystemRow } from './ProjectTimelineSystemRow';

type OriginProposal = ProjectOrigin['proposals'][number];

const linkClassName = 'text-primary underline underline-offset-2';

/**
 * The oldest rows of the timeline of a project made from proposals, newest
 * first: the row that started the project, then the outcome and the
 * submission of each proposal, the last linked first.
 */
export const ProjectOriginTimelineRows = ({
  origin,
  createdAt,
  creators,
}: {
  origin: ProjectOrigin;
  /** When the project was created. Omit to show no started row. */
  createdAt?: string;
  /** Who the started row names. Empty for no name. */
  creators: ProjectWithAccess['creators'];
}) => {
  const isCombined = origin.proposals.length > 1;

  return (
    <>
      {createdAt ? (
        <li>
          <ProjectTimelineSystemRow
            icon={<LuFolder className="size-5" />}
            dateTime={createdAt}
          >
            <ProjectStartedSentence
              creators={creators}
              proposalCount={origin.proposals.length}
            />
          </ProjectTimelineSystemRow>
        </li>
      ) : null}
      {[...origin.proposals].reverse().map((proposal) => (
        <ProposalTimelineRows
          key={proposal.id}
          proposal={proposal}
          process={origin.process}
          isCombined={isCombined}
        />
      ))}
    </>
  );
};

const ProjectStartedSentence = ({
  creators,
  proposalCount,
}: {
  creators: ProjectWithAccess['creators'];
  proposalCount: number;
}) => {
  const t = useTranslations('projects.updates');
  const names = () => (
    <ProjectStewardNames stewards={creators} linkClassName={linkClassName} />
  );

  if (proposalCount > 1) {
    return creators.length > 0
      ? t.rich('combinedEvent', { names, count: proposalCount })
      : t('combinedEventNoActor', { count: proposalCount });
  }

  return creators.length > 0
    ? t.rich('turnedIntoProjectEvent', { names })
    : t('turnedIntoProjectEventNoActor');
};

const ProposalTimelineRows = ({
  proposal,
  process,
  isCombined,
}: {
  proposal: OriginProposal;
  process: ProjectOrigin['process'];
  isCombined: boolean;
}) => {
  const t = useTranslations('projects.updates');
  const { submittedBy } = proposal;
  const proposalLink = () => (
    <ProposalLink proposal={proposal} processSlug={process.slug} />
  );
  const processLink = () =>
    process.slug ? (
      <Link href={`/decisions/${process.slug}`} className={linkClassName}>
        <bdi>{process.name}</bdi>
      </Link>
    ) : (
      <bdi>{process.name}</bdi>
    );
  const submitterLink = (chunks: ReactNode) =>
    submittedBy && !submittedBy.isAnonymous ? (
      <Link href={getProfilePath(submittedBy)} className={linkClassName}>
        <bdi>{chunks}</bdi>
      </Link>
    ) : (
      <bdi>{chunks}</bdi>
    );

  let submittedSentence: ReactNode;
  if (isCombined) {
    submittedSentence = submittedBy
      ? t.rich('proposalSubmittedInCombinedEvent', {
          name: submittedBy.name,
          profile: submitterLink,
          proposal: proposalLink,
          process: processLink,
        })
      : t.rich('proposalSubmittedInCombinedEventNoActor', {
          proposal: proposalLink,
          process: processLink,
        });
  } else {
    submittedSentence = submittedBy
      ? t.rich('proposalSubmittedEvent', {
          name: submittedBy.name,
          profile: submitterLink,
          process: processLink,
        })
      : t.rich('proposalSubmittedEventNoActor', { process: processLink });
  }

  return (
    <>
      {proposal.selectedAt ? (
        <li>
          <ProjectTimelineSystemRow
            icon={<LuCircleCheck className="size-5" />}
            dateTime={proposal.selectedAt}
          >
            {isCombined
              ? t.rich('proposalSelectedInCombinedEvent', {
                  proposal: proposalLink,
                  count: proposal.voteCount,
                })
              : t('proposalSelectedEvent', { count: proposal.voteCount })}
          </ProjectTimelineSystemRow>
        </li>
      ) : null}
      <li>
        <ProjectTimelineSystemRow
          icon={<LuFileText className="size-5" />}
          dateTime={proposal.submittedAt}
        >
          {submittedSentence}
        </ProjectTimelineSystemRow>
      </li>
    </>
  );
};

const ProposalLink = ({
  proposal,
  processSlug,
}: {
  proposal: OriginProposal;
  processSlug: string | null;
}) =>
  processSlug ? (
    <Link
      href={decisionProposalHref({
        decisionSlug: processSlug,
        profileId: proposal.profileId,
      })}
      className={linkClassName}
    >
      <bdi>{proposal.title}</bdi>
    </Link>
  ) : (
    <bdi>{proposal.title}</bdi>
  );
