import { Section, Text } from 'react-email';

import { CtaButton } from '../components/CtaButton';
import EmailTemplate from '../components/EmailTemplate';
import { Footnote } from '../components/Footnote';

export const ProjectArchivedEmail = ({
  stewardName = 'A steward',
  projectName,
  reason,
  projectUrl,
}: {
  stewardName: string;
  projectName: string;
  reason: string;
  projectUrl: string;
}) => (
  <EmailTemplate previewText={`${stewardName} archived ${projectName}`}>
    <Text className="my-8 text-lg">
      <strong>
        <bdi>{stewardName}</bdi>
      </strong>{' '}
      archived{' '}
      <strong>
        <bdi>{projectName}</bdi>
      </strong>
      .
    </Text>

    <Section className="my-6">
      <Text
        dir="auto"
        className="text-neutral-charcoal my-0 text-lg wrap-anywhere whitespace-pre-wrap"
      >
        {reason}
      </Text>
    </Section>

    <CtaButton href={projectUrl}>View project</CtaButton>

    <Footnote>
      You're receiving this because you follow <bdi>{projectName}</bdi>.
    </Footnote>
  </EmailTemplate>
);

ProjectArchivedEmail.subject = ({
  stewardName,
  projectName,
}: {
  stewardName: string;
  projectName: string;
}) => `${stewardName} archived ${projectName}`;

ProjectArchivedEmail.PreviewProps = {
  stewardName: 'Tool Library',
  projectName: 'Shade trees on Elm Street',
  reason: 'The site closed for good. We could not renew the lease.',
  projectUrl:
    'https://common.oneproject.org/projects/shade-trees-on-elm-street',
} satisfies Parameters<typeof ProjectArchivedEmail>[0];

export default ProjectArchivedEmail;
