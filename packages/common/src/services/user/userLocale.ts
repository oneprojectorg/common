import { invalidate } from '@op/cache';
import { and, db, eq, isNull } from '@op/db/client';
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

  return row.locale ?? DEFAULT_LOCALE;
};

// First-choice write for the SMS menu: the `locale IS NULL` gate in the WHERE
// makes it apply at most once, so concurrent or repeated digit replies cannot
// overwrite a stored choice (ADR 0008's derive-the-pending-step-from-the-row).
export const applyInitialUserLocale = async ({
  authUserId,
  locale,
}: {
  authUserId: string;
  locale: string;
}): Promise<{ applied: boolean; locale: SupportedLocale }> => {
  if (!isSupportedLocale(locale)) {
    throw new ValidationError(`Unsupported locale: ${locale}`);
  }

  const [updated] = await db
    .update(users)
    .set({ locale })
    .where(and(eq(users.authUserId, authUserId), isNull(users.locale)))
    .returning({ locale: users.locale });

  if (updated) {
    // getMyAccount serves the users row from the user cache.
    await invalidate({ type: 'user', params: [authUserId] });
    return { applied: true, locale };
  }

  // Zero rows means the locale was already set or the user is unknown.
  const row = await db.query.users.findFirst({
    where: { authUserId },
    columns: { locale: true },
  });

  if (!row) {
    throw new NotFoundError('User not found');
  }

  // A stored value equal to the request is a retry of a write whose step
  // result was lost: report it applied and purge again, so the retry reaches
  // the first attempt's result.
  if (row.locale === locale) {
    await invalidate({ type: 'user', params: [authUserId] });
    return { applied: true, locale };
  }

  return { applied: false, locale: row.locale ?? DEFAULT_LOCALE };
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
