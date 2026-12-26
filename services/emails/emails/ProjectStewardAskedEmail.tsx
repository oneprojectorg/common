import { Text } from 'react-email';

import { CtaButton } from '../components/CtaButton';
import EmailTemplate from '../components/EmailTemplate';
import { Footnote } from '../components/Footnote';

export const ProjectStewardAskedEmail = ({
  askerName = 'A Common user',
  organizationName,
  projectName,
  projectUrl,
}: {
  askerName: string;
  organizationName: string;
  projectName: string;
  projectUrl: string;
}) => (
  <EmailTemplate
    previewText={`${askerName} asked ${organizationName} to co-steward ${projectName}`}
  >
    <Text className="my-8 text-lg">
      <strong>
        <bdi>{askerName}</bdi>
      </strong>{' '}
      asked{' '}
      <strong>
        <bdi>{organizationName}</bdi>
      </strong>{' '}
      to co-steward{' '}
      <strong>
        <bdi>{projectName}</bdi>
      </strong>
      .
    </Text>

    <Text className="my-6 text-lg">
      Your organization becomes a steward of the project only when an Admin
      accepts.
    </Text>

    <CtaButton href={projectUrl}>Accept or decline</CtaButton>

    <Footnote>
      You're receiving this because you are an Admin of{' '}
      <bdi>{organizationName}</bdi>.
    </Footnote>
  </EmailTemplate>
);

ProjectStewardAskedEmail.subject = ({
  askerName,
  organizationName,
  projectName,
}: {
  askerName: string;
  organizationName: string;
  projectName: string;
}) => `${askerName} asked ${organizationName} to co-steward ${projectName}`;

ProjectStewardAskedEmail.PreviewProps = {
  askerName: 'Jordan Rivera',
  organizationName: 'Tool Library',
  projectName: 'Shade trees on Elm Street',
  projectUrl:
    'https://common.oneproject.org/projects/shade-trees-on-elm-street',
} satisfies Parameters<typeof ProjectStewardAskedEmail>[0];

export default ProjectStewardAskedEmail;
