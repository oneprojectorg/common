import { OPNodemailer, render } from '@op/emails';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { sendAuthEmail } from './sendAuthEmail';

vi.mock('@op/emails', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@op/emails')>()),
  OPNodemailer: vi.fn(),
}));

const mailer = vi.mocked(OPNodemailer);

const lastSend = () => {
  const call = mailer.mock.calls.at(-1)?.[0];
  if (!call) {
    throw new Error('OPNodemailer was not called');
  }
  return call;
};

beforeEach(() => {
  mailer.mockReset();
  mailer.mockResolvedValue(undefined);
});

const CODE_EMAIL_COPY = {
  signup:
    'Your confirmation code is ready below. Enter it in your open browser window, and',
  login: 'Your login code is ready below',
  emailClaim: 'to finish creating your profile',
};

describe('sendAuthEmail', () => {
  it.each([
    ['signup', 'Confirm your email'],
    ['login', 'Your Common login code'],
    ['emailClaim', 'Confirm your email'],
  ] as const)(
    'renders the %s email with its subject, its own copy and the code',
    async (kind, subject) => {
      await sendAuthEmail({
        to: 'person@example.org',
        kind,
        token: '4815162342',
      });

      const send = lastSend();
      expect(send.to).toBe('person@example.org');
      expect(send.subject).toBe(subject);

      const html = await render(send.component());
      expect(html).toContain('4815162342');
      expect(html).not.toContain('{{ .Token }}');
      for (const [otherKind, copy] of Object.entries(CODE_EMAIL_COPY)) {
        if (otherKind === kind) {
          expect(html).toContain(copy);
        } else {
          expect(html).not.toContain(copy);
        }
      }
    },
  );

  it('tells the current address where the change goes and that both codes are needed', async () => {
    await sendAuthEmail({
      to: 'old@example.org',
      kind: 'emailChange',
      token: '4815162342',
      recipient: 'current',
      newEmail: 'new@example.org',
      bothCodesNeeded: true,
    });

    const send = lastSend();
    expect(send.to).toBe('old@example.org');
    expect(send.subject).toBe('Confirm your email change');

    const html = await render(send.component());
    expect(html).toContain('4815162342');
    expect(html).toContain('<strong>new@example.org</strong>');
    expect(html).toContain('also need the code sent to new@example.org');
    expect(html).toContain('Your email stays');
    expect(html).toContain('someone may be signed in to your account');
    expect(html).not.toContain('the account’s current email');
    expect(html).not.toContain('Someone may have typed your address');
  });

  it('tells the new address a second code is needed, without naming the current address', async () => {
    await sendAuthEmail({
      to: 'new@example.org',
      kind: 'emailChange',
      token: '4815162342',
      recipient: 'new',
      newEmail: 'new@example.org',
      bothCodesNeeded: true,
    });

    const html = await render(lastSend().component());
    expect(html).toContain('4815162342');
    expect(html).toContain(
      'also need the code sent to the account’s current email',
    );
    expect(html).toContain('Someone may have typed your address by mistake');
    expect(html).not.toContain('Your email stays');
    expect(html).not.toContain('someone may be signed in');
    expect(html).not.toContain('You asked to change the email');
  });

  it('leaves out the second-code line when only the new address gets a code', async () => {
    await sendAuthEmail({
      to: 'new@example.org',
      kind: 'emailChange',
      token: '4815162342',
      recipient: 'new',
      newEmail: 'new@example.org',
      bothCodesNeeded: false,
    });

    const html = await render(lastSend().component());
    expect(html).toContain('4815162342');
    expect(html).not.toContain('also need the code');
  });

  it('renders the email-changed notice with the new address and no code', async () => {
    await sendAuthEmail({
      to: 'old@example.org',
      kind: 'emailChangedNotice',
      newEmail: 'new@example.org',
    });

    const send = lastSend();
    expect(send.to).toBe('old@example.org');
    expect(send.subject).toBe('Your Common email was changed');

    const html = await render(send.component());
    expect(html).toContain('was changed from this address to');
    expect(html).toContain('<strong>new@example.org</strong>');
    expect(html).toContain('If you didn’t make this change');
    expect(html).not.toContain('{{ .Token }}');
  });
});
