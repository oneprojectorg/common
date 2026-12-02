import { type PhoneNumber, toGoTruePhoneFormat } from '@op/common/client';

export interface EmailChangeUser {
  email?: string;
  new_email?: string;
}

export interface PhoneChangeUser {
  phone?: string;
  new_phone?: string;
}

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
