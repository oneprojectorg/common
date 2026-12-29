import { Section, Text } from 'react-email';

import { CtaButton } from '../components/CtaButton';
import EmailTemplate from '../components/EmailTemplate';
import { Footnote } from '../components/Footnote';

export const ProjectUpdateNotificationEmail = ({
  authorName = 'A Common user',
  projectName,
  updateContent,
  projectUrl,
}: {
  authorName: string;
  projectName: string;
  updateContent: string;
  projectUrl: string;
}) => {
  const previewSnippet =
    updateContent.length > 50
      ? `${updateContent.slice(0, 50)}...`
      : updateContent;

  return (
    <EmailTemplate
      previewText={`${authorName} posted an update in ${projectName}: "${previewSnippet}"`}
    >
      <Text className="my-8 text-lg">
        <strong>{authorName}</strong> posted an update in{' '}
        <strong>{projectName}</strong>.
      </Text>

      <Section className="my-6">
        <Text className="text-neutral-charcoal my-0 text-lg wrap-anywhere whitespace-pre-wrap">
          "{updateContent}"
        </Text>
      </Section>

      <CtaButton href={projectUrl}>View update</CtaButton>

      <Footnote>
        You're receiving this because you follow {projectName}.
      </Footnote>
    </EmailTemplate>
  );
};

ProjectUpdateNotificationEmail.subject = (
  authorName: string,
  projectName: string,
) => `${authorName} posted an update in ${projectName}`;

ProjectUpdateNotificationEmail.PreviewProps = {
  authorName: 'Jordan Rivera',
  projectName: 'Riverside Community Garden',
  updateContent:
    'We planted the first ten trees on Saturday. Thank you to everyone who came!',
  projectUrl:
    'https://common.oneproject.org/projects/riverside-community-garden',
} satisfies Parameters<typeof ProjectUpdateNotificationEmail>[0];

export default ProjectUpdateNotificationEmail;
