import { phoneNumberSchema } from '@op/common/client';
import { describe, expect, it } from 'vitest';

import {
  isEmailChangeApplied,
  isPhoneChangeApplied,
} from './channelChangeApplied';

describe('isEmailChangeApplied', () => {
  it('reports applied when GoTrue stored the lowercased address with no pending change', () => {
    const user = { email: 'member@example.test', new_email: undefined };

    expect(isEmailChangeApplied({ user, email: ' Member@Example.Test ' })).toBe(
      true,
    );
  });

  it('reports pending while GoTrue holds a new_email', () => {
    const user = {
      email: 'member@example.test',
      new_email: 'member@example.test',
    };

    expect(isEmailChangeApplied({ user, email: 'member@example.test' })).toBe(
      false,
    );
  });

  it('reports pending when the stored email is still the old one', () => {
    const user = { email: 'old@example.test', new_email: undefined };

    expect(isEmailChangeApplied({ user, email: 'new@example.test' })).toBe(
      false,
    );
  });

  it('reports pending when the response carries no user', () => {
    expect(
      isEmailChangeApplied({ user: null, email: 'member@example.test' }),
    ).toBe(false);
    expect(
      isEmailChangeApplied({ user: undefined, email: 'member@example.test' }),
    ).toBe(false);
  });

  it("treats GoTrue's empty-string new_email as no pending change", () => {
    const user = { email: 'member@example.test', new_email: '' };

    expect(isEmailChangeApplied({ user, email: 'member@example.test' })).toBe(
      true,
    );
  });
});

describe('isPhoneChangeApplied', () => {
  const phone = phoneNumberSchema.parse('+15005551234');

  it('reports applied when GoTrue stored the number without the plus and no change is pending', () => {
    const user = { phone: '15005551234', new_phone: undefined };

    expect(isPhoneChangeApplied({ user, phone })).toBe(true);
  });

  it('reports pending while GoTrue holds a new_phone', () => {
    const user = { phone: '15005551234', new_phone: '15005551234' };

    expect(isPhoneChangeApplied({ user, phone })).toBe(false);
  });

  it('reports pending when the stored number is still the old one', () => {
    const user = { phone: '15005559999', new_phone: undefined };

    expect(isPhoneChangeApplied({ user, phone })).toBe(false);
  });

  it('reports pending when the response carries no user', () => {
    expect(isPhoneChangeApplied({ user: null, phone })).toBe(false);
    expect(isPhoneChangeApplied({ user: undefined, phone })).toBe(false);
  });

  it("treats GoTrue's empty-string new_phone as no pending change", () => {
    const user = { phone: '15005551234', new_phone: '' };

    expect(isPhoneChangeApplied({ user, phone })).toBe(true);
  });
});
