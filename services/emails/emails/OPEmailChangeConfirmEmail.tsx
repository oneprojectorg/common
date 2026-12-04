import { OP_EMAIL_HELP } from '@op/core';
import type { ReactNode } from 'react';
import { Text } from 'react-email';

import EmailTemplate from '../components/EmailTemplate';
import { Header } from '../components/Header';
import { InlineLink } from '../components/InlineLink';
import { OtpCode } from '../components/OtpCode';
import { OtpFootnote } from '../components/OtpFootnote';

interface OPEmailChangeConfirmEmailProps {
  token: string;
  /** The new address is unverified, so its copy never names the current one. */
  recipient: 'current' | 'new';
  newEmail: string;
  /** Secure email change: each address got a code and both must be entered. */
  bothCodesNeeded: boolean;
}

interface RecipientCopy {
  intro: ReactNode;
  otherCode: string;
  notYou: ReactNode;
}

/** The `email_change` auth email for an account that already has an email. */
export const OPEmailChangeConfirmEmail = ({
  token,
  recipient,
  newEmail,
  bothCodesNeeded,
}: OPEmailChangeConfirmEmailProps) => {
  const copy = recipientCopy(newEmail)[recipient];

  return (
    <EmailTemplate previewText="Your Common confirmation code">
      <Header>Confirm your email change</Header>
      <Text className="mt-8 text-lg">{copy.intro}</Text>

      <OtpCode token={token} />

      {bothCodesNeeded ? (
        <Text className="text-lg">
          {copy.otherCode} The change goes through only once you enter both
          codes.
        </Text>
      ) : null}

      <Text className="text-lg">{copy.notYou}</Text>

      <OtpFootnote />
    </EmailTemplate>
  );
};

OPEmailChangeConfirmEmail.subject = 'Confirm your email change';

OPEmailChangeConfirmEmail.PreviewProps = {
  token: '2138295687',
  recipient: 'current',
  newEmail: 'new@example.org',
  bothCodesNeeded: true,
} satisfies OPEmailChangeConfirmEmailProps;

export default OPEmailChangeConfirmEmail;

const recipientCopy = (
  newEmail: string,
): Record<OPEmailChangeConfirmEmailProps['recipient'], RecipientCopy> => ({
  current: {
    intro: (
      <>
        You asked to change the email on your Common account to{' '}
        <strong>{newEmail}</strong>. Enter the code below in your open browser
        window.
      </>
    ),
    otherCode: `You’ll also need the code sent to ${newEmail}.`,
    notYou: (
      <>
        If you didn’t ask for this, don’t share this code. Your email stays the
        same, but someone may be signed in to your account, so send us an{' '}
        <InlineLink href={`mailto:${OP_EMAIL_HELP}`}>email</InlineLink> right
        away.
      </>
    ),
  },
  new: {
    intro:
      'Enter the code below in your open browser window to use this address for your Common account.',
    otherCode: 'You’ll also need the code sent to the account’s current email.',
    notYou:
      'If you didn’t expect this email, ignore it. Someone may have typed your address by mistake.',
  },
});
