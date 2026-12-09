import type { AuthEmailSend } from './handleAuthEmailHook';

/** Renders and sends one auth email through the shared mailer. */
export const sendAuthEmail = async (send: AuthEmailSend): Promise<void> => {
  // Dynamic import keeps the react-email bundle out of callers that never send.
  const emails = await import('@op/emails');

  const { subject, component } = (() => {
    switch (send.kind) {
      case 'signup':
      case 'login':
      case 'emailClaim': {
        const Email = {
          signup: emails.OPSignupCodeEmail,
          login: emails.OPLoginCodeEmail,
          emailClaim: emails.OPEmailChangeCodeEmail,
        }[send.kind];
        return {
          subject: Email.subject,
          component: () => Email({ token: send.token }),
        };
      }
      case 'emailChange': {
        const Email = emails.OPEmailChangeConfirmEmail;
        return {
          subject: Email.subject,
          component: () =>
            Email({
              token: send.token,
              recipient: send.recipient,
              newEmail: send.newEmail,
              bothCodesNeeded: send.bothCodesNeeded,
            }),
        };
      }
      case 'emailChangedNotice': {
        const Email = emails.OPEmailChangedEmail;
        return {
          subject: Email.subject,
          component: () => Email({ newEmail: send.newEmail }),
        };
      }
    }
  })();

  await emails.OPNodemailer({ to: send.to, subject, component });
};
