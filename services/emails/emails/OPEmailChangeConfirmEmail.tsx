import { Text } from 'react-email';

import EmailTemplate from '../components/EmailTemplate';
import { Header } from '../components/Header';
import { OtpCode } from '../components/OtpCode';
import { OtpFootnote } from '../components/OtpFootnote';

interface OPEmailChangeConfirmEmailProps {
  token: string;
  currentEmail: string;
  newEmail: string;
}

/**
 * The `email_change` auth email for an account that already has an email.
 * With secure email change on, each address gets its own code in this email.
 */
export const OPEmailChangeConfirmEmail = ({
  token,
  currentEmail,
  newEmail,
}: OPEmailChangeConfirmEmailProps) => {
  return (
    <EmailTemplate previewText="Your Common confirmation code">
      <Header>Confirm your email change</Header>
      <Text className="mt-8 text-lg">
        You asked to change the email on your Common account from{' '}
        <strong>{currentEmail}</strong> to <strong>{newEmail}</strong>. Enter
        the code below in your open browser window to confirm the change.
      </Text>

      <OtpCode token={token} />

      <Text className="text-lg">
        If you didn’t ask for this, ignore this email. Your email stays the
        same.
      </Text>

      <OtpFootnote />
    </EmailTemplate>
  );
};

OPEmailChangeConfirmEmail.subject = 'Confirm your email change';

OPEmailChangeConfirmEmail.PreviewProps = {
  token: '2138295687',
  currentEmail: 'old@example.org',
  newEmail: 'new@example.org',
} satisfies OPEmailChangeConfirmEmailProps;

export default OPEmailChangeConfirmEmail;
