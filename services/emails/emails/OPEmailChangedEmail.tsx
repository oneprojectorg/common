import { OP_EMAIL_HELP } from '@op/core';
import { Text } from 'react-email';

import EmailTemplate from '../components/EmailTemplate';
import { Footnote } from '../components/Footnote';
import { Header } from '../components/Header';
import { InlineLink } from '../components/InlineLink';

interface OPEmailChangedEmailProps {
  newEmail: string;
}

/** The `email_changed_notification` security email, sent to the previous address. */
export const OPEmailChangedEmail = ({ newEmail }: OPEmailChangedEmailProps) => {
  return (
    <EmailTemplate previewText="The email on your Common account changed">
      <Header>Your email was changed</Header>
      <Text className="mt-8 text-lg">
        The email on your Common account is now <strong>{newEmail}</strong>. You
        won’t get emails about your account at this address anymore.
      </Text>

      <Footnote>
        If you didn’t make this change, send us an{' '}
        <InlineLink href={`mailto:${OP_EMAIL_HELP}`}>email</InlineLink> right
        away.
      </Footnote>
    </EmailTemplate>
  );
};

OPEmailChangedEmail.subject = 'Your Common email was changed';

OPEmailChangedEmail.PreviewProps = {
  newEmail: 'new@example.org',
} satisfies OPEmailChangedEmailProps;

export default OPEmailChangedEmail;
