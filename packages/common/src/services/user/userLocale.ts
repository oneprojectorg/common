import { invalidate } from '@op/cache';
import { db, eq } from '@op/db/client';
import { type UserLocale, users } from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../utils/error';
import {
  type SupportedLocale,
  isSupportedLocale,
} from '../translation/locales';

type MutuallyAssignable<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;
type Assert<T extends true> = T;
// Compile-time check: the users.locale column union (services/db cannot import
// @op/common/locales) must stay in step with SUPPORTED_LOCALES. Exported only
// so the assertion is referenced; it fails to compile when the unions drift.
export type LocaleColumnMatchesSupportedLocales = Assert<
  MutuallyAssignable<UserLocale, SupportedLocale>
>;

const DEFAULT_LOCALE: SupportedLocale = 'en';

export const getUserLocale = async ({
  authUserId,
}: {
  authUserId: string;
}): Promise<SupportedLocale> => {
  const row = await db.query.users.findFirst({
    where: { authUserId },
    columns: { locale: true },
  });

  if (!row) {
    throw new NotFoundError('User not found');
  }

  // The column is varchar, so a value stored before a locale was dropped from
  // SUPPORTED_LOCALES can be out of the union; degrade it to the default the
  // same way userEncoder does.
  return row.locale && isSupportedLocale(row.locale)
    ? row.locale
    : DEFAULT_LOCALE;
};

export const setUserLocale = async ({
  authUserId,
  locale,
}: {
  authUserId: string;
  locale: string;
}): Promise<SupportedLocale> => {
  if (!isSupportedLocale(locale)) {
    throw new ValidationError(`Unsupported locale: ${locale}`);
  }

  const [updated] = await db
    .update(users)
    .set({ locale })
    .where(eq(users.authUserId, authUserId))
    .returning({ locale: users.locale });

  if (!updated) {
    throw new NotFoundError('User not found');
  }

  // getMyAccount serves the users row from the user cache.
  await invalidate({ type: 'user', params: [authUserId] });

  return locale;
};
