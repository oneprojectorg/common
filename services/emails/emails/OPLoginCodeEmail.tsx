import { OP_EMAIL_HELP } from '@op/core';
import { Section, Text } from 'react-email';

import EmailTemplate from '../components/EmailTemplate';
import { Footnote } from '../components/Footnote';
import { Header } from '../components/Header';
import { InlineLink } from '../components/InlineLink';

interface OPLoginCodeEmailProps {
  /** Preview only. GoTrue fills `{{ .Token }}` itself when this is absent. */
  token?: string;
}

/**
 * Source of `supabase/templates/magiclink.html`. The snapshot test keeps the
 * two in sync; `pnpm w:emails test -- -u` regenerates the HTML.
 */
export const OPLoginCodeEmail = ({ token }: OPLoginCodeEmailProps = {}) => {
  return (
    <EmailTemplate previewText="Your Common login code">
      <Header>Login</Header>
      <Text className="mt-8 text-lg">
        Your login code is ready below. Enter it in your open browser window,
        and we’ll get you signed in.
      </Text>

      <Section className="mt-6 mb-6">
        <Text className="login-code bg-neutral-gray1 border-neutral-gray2 text-neutral-charcoal m-0 block rounded-lg border border-solid px-4 py-3 text-center font-mono text-xl font-medium tracking-[0.25em] whitespace-nowrap md:text-2xl">
          {token ?? '{{ .Token }}'}
        </Text>
      </Section>

      <Footnote>
        This code will only be valid for the next 10 minutes. If you’re having
        problems, send us an{' '}
        <InlineLink href={`mailto:${OP_EMAIL_HELP}`}>email</InlineLink>.
      </Footnote>
    </EmailTemplate>
  );
};

OPLoginCodeEmail.subject = 'Your Common login code';

OPLoginCodeEmail.PreviewProps = {
  token: '2138295687',
} satisfies OPLoginCodeEmailProps;

export default OPLoginCodeEmail;
