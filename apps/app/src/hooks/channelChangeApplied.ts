import { type PhoneNumber, toGoTruePhoneFormat } from '@op/common/client';

export interface EmailChangeUser {
  email?: string;
  new_email?: string;
}

export interface PhoneChangeUser {
  phone?: string;
  new_phone?: string;
}

// `updateUser({ email | phone })` applies the change on the spot when the
// deployment autoconfirms it; a pending change would dead-end on a code
// screen with no code sent. GoTrue lowercases the stored email and stores
// the phone without the leading `+`, so compare on its formats.

export const isEmailChangeApplied = ({
  user,
  email,
}: {
  user: EmailChangeUser | null | undefined;
  email: string;
}): boolean => user?.email === email.trim().toLowerCase() && !user?.new_email;

export const isPhoneChangeApplied = ({
  user,
  phone,
}: {
  user: PhoneChangeUser | null | undefined;
  phone: PhoneNumber;
}): boolean =>
  (user?.phone ?? '') === toGoTruePhoneFormat(phone) && !user?.new_phone;
