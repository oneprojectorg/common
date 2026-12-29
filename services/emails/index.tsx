import { APP_NAME, noReplyEmail } from '@op/core';
import { logger } from '@op/logging';
import nodemailer from 'nodemailer';
import { render } from 'react-email';
import { Resend } from 'resend';
import z from 'zod';

type RenderParameter = Parameters<typeof render>;

export interface BatchEmailItem {
  to: string;
  subject: string;
  /**
   * Display name only — the recipient-facing sender ("<admin> via Common").
   * The mailbox is not caller-controlled; see `formatFromAddress`.
   */
  from?: string;
  component: () => React.JSX.Element;
}

/**
 * Builds the From header for every outbound email. The display name is the
 * sender we want the recipient to recognise ("<admin> via Common"), which
 * reads enough like a direct message that recipients reply to it. The mailbox
 * therefore has to be the unmonitored no-reply address: sending from support
 * routed those replies to staff who could not answer them, while the admin the
 * recipient meant to reach never saw them. A no-reply mailbox bounces instead,
 * telling the recipient to contact the admin directly.
 */
export const formatFromAddress = (displayName?: string) =>
  `${displayName ?? APP_NAME} <${noReplyEmail}>`;

// Reject CR/LF before passing addresses to nodemailer/Resend — prevents
// SMTP header injection (extra Bcc:, Subject:, etc.) since z.string().email()
// alone does not strip control chars from every accepted shape.
const safeEmailSchema = z
  .string()
  .email()
  .refine((value) => !/[\r\n]/.test(value), {
    message: 'Email must not contain CR or LF characters',
  });

// Module-scope, pooled transport — without this, every send paid a fresh
// TLS handshake and kept Vercel waitUntil alive through the full SMTP
// round-trip.
const createPooledTransporter = () => {
  const { EMAIL_SMTP_URL, RESEND_PASSWORD } = process.env;

  // Local/self-hosted override: nodemailer accepts a connection URL directly,
  // so a dev inbox (mailpit/inbucket) can stand in for Resend SMTP.
  if (EMAIL_SMTP_URL) {
    return nodemailer.createTransport(EMAIL_SMTP_URL);
  }

  return nodemailer.createTransport({
    host: 'smtp.resend.com',
    port: 465,
    secure: true,
    auth: {
      user: 'resend',
      pass: RESEND_PASSWORD,
    },
    pool: true,
    maxConnections: 5,
    maxMessages: 100,
  });
};

let cachedTransporter: ReturnType<typeof createPooledTransporter> | null = null;

const getTransporter = () => {
  if (!cachedTransporter) {
    cachedTransporter = createPooledTransporter();
  }
  return cachedTransporter;
};

/** Renders and sends one email through the configured SMTP transport. */
const sendSmtpEmail = async ({
  to,
  from,
  component,
  subject,
  renderOptions,
}: BatchEmailItem & { renderOptions?: RenderParameter[1] }) => {
  const html = await render(component(), renderOptions);

  return getTransporter().sendMail({
    from: formatFromAddress(from),
    to: safeEmailSchema.parse(to),
    subject,
    html,
  });
};

export const OPNodemailer = async ({
  to,
  from,
  component,
  subject,
  renderOptions,
}: {
  to: string;
  from?: string;
  subject: string;
  component: {
    (): React.JSX.Element;
  };
  renderOptions?: RenderParameter[1];
}) => {
  await sendSmtpEmail({ to, from, component, subject, renderOptions });
};

// Initialize Resend client
let resendClient: Resend | null = null;

const getResendClient = () => {
  if (!resendClient) {
    const { RESEND_PASSWORD } = process.env;
    if (!RESEND_PASSWORD) {
      throw new Error('RESEND_PASSWORD environment variable is required');
    }
    resendClient = new Resend(RESEND_PASSWORD);
  }
  return resendClient;
};

export const OPBatchSend = async (
  emails: BatchEmailItem[],
  {
    idempotencyKeyPrefix,
  }: {
    /**
     * Makes a retry replay instead of re-deliver. Scope it to one attempt-set
     * (an Inngest run id): Resend keeps a key for 24h and answers a reused key
     * with a different payload with a 409.
     */
    idempotencyKeyPrefix?: string;
  } = {},
) => {
  if (emails.length === 0) {
    return { data: [], errors: [] };
  }

  const results: { id: string }[] = [];
  const errors: { email: string; error: any }[] = [];

  if (process.env.EMAIL_SMTP_URL) {
    for (const email of emails) {
      try {
        const info = await sendSmtpEmail(email);
        results.push({ id: info.messageId });
      } catch (error) {
        // The caller turns this into a generic "delivery failed" for the
        // client, so the transport's own error is only ever visible here.
        logger.error('SMTP email send failed', { error });
        errors.push({ email: email.to, error });
      }
    }

    return { data: results, errors };
  }

  const resend = getResendClient();
  const batchSize = 100; // Resend's limit

  // Process emails in chunks of 100
  for (let i = 0; i < emails.length; i += batchSize) {
    const batch = emails.slice(i, i + batchSize);

    try {
      const batchPayload = batch.map(({ to, subject, from, component }) => ({
        from: formatFromAddress(from),
        to: safeEmailSchema.parse(to),
        subject,
        react: component(),
      }));

      const { data, error } = await resend.batch.send(
        batchPayload,
        idempotencyKeyPrefix
          ? { idempotencyKey: `${idempotencyKeyPrefix}/chunk-${i / batchSize}` }
          : {},
      );

      if (error) {
        // Resend answers a rejected batch with a structured error (name,
        // message, statusCode) and no per-recipient detail. The caller
        // replaces it with a generic "delivery failed", so log it here or it
        // is lost. Recipients are personal data and stay out of the record.
        logger.error('Resend batch send rejected', {
          error,
          recipientCount: batch.length,
        });
        // If batch fails, mark all emails in this batch as failed
        batch.forEach((email) => {
          errors.push({ email: email.to, error });
        });
      } else {
        // The batch endpoint responds { data: [{ id }, ...] } and the SDK
        // hands that body back as `data`, so the per-email ids sit at
        // data.data — pushing `data` itself would count 100-email chunks,
        // making "N sent" logs lie for any send over one email.
        // https://resend.com/docs/api-reference/emails/send-batch-emails
        results.push(...(data?.data ?? []));
      }
    } catch (error) {
      // Thrown before or during the request: an address that failed
      // safeEmailSchema, a render error, or a network failure to Resend.
      logger.error('Resend batch send threw', {
        error,
        recipientCount: batch.length,
      });
      // If batch fails, mark all emails in this batch as failed
      batch.forEach((email) => {
        errors.push({ email: email.to, error });
      });
    }
  }

  return { data: results, errors };
};

export * from './emails/OPInvitationEmail';
export * from './emails/OPRelationshipRequestEmail';
export * from './emails/CommentNotificationEmail';
export * from './emails/ReactionNotificationEmail';
export * from './emails/ProposalSubmittedEmail';
export * from './emails/PhaseTransitionEmail';
export * from './emails/VoteSubmittedEmail';
export * from './emails/RevisionResubmittedEmail';
export * from './emails/ReviewSubmittedEmail';
export * from './emails/ReviewReminderEmail';
export * from './emails/RevisionRequestedEmail';
export * from './emails/DecisionUpdateNotificationEmail';
export * from './emails/ContentFlaggedEmail';
export * from './emails/ProposalMergedEmail';
export * from './emails/ProposalMergedIntoYoursEmail';
export * from './emails/ProposalRejectedEmail';
export * from './emails/DecisionResultEmail';
export * from './emails/CategoryDevelopmentConfirmedAdminEmail';
export * from './emails/CategoryAssignmentConfirmedEmail';
export * from './emails/CategoryAssignmentUnconfirmedEmail';

export { render } from 'react-email';
