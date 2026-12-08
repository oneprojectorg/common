import { invalidate } from '@op/cache';
import { and, db, eq, isNull } from '@op/db/client';
import { users } from '@op/db/schema';

import { NotFoundError, ValidationError } from '../../utils/error';
import {
  type SupportedLocale,
  isSupportedLocale,
} from '../translation/locales';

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
    throw new NotFoundError('User');
  }

  // The column is varchar, so a value stored before a locale was dropped from
  // SUPPORTED_LOCALES can be out of the union; degrade it to the default.
  // Note the asymmetry: userEncoder serves null ("not chosen") so account
  // reads let the client negotiate, while server-side callers of this op
  // (emails, SMS) need a concrete locale and get 'en'.
  return row.locale && isSupportedLocale(row.locale)
    ? row.locale
    : DEFAULT_LOCALE;
};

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
    await invalidate({ type: 'user', params: [authUserId] });
    return { applied: true, locale };
  }

  const row = await db.query.users.findFirst({
    where: { authUserId },
    columns: { locale: true },
  });

  if (!row) {
    throw new NotFoundError('User');
  }

  if (row.locale === locale) {
    // Likely our own write that crashed between the update and the
    // invalidation: repair the cache, but report not applied so a repeated
    // digit falls through to the ordinary grammars.
    await invalidate({ type: 'user', params: [authUserId] });
    return { applied: false, locale };
  }

  // The column is a plain varchar; degrade a stored value the platform no
  // longer supports to the default, as getUserLocale does.
  return {
    applied: false,
    locale:
      row.locale && isSupportedLocale(row.locale) ? row.locale : DEFAULT_LOCALE,
  };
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
    throw new NotFoundError('User');
  }

  // getMyAccount serves the users row from the user cache.
  await invalidate({ type: 'user', params: [authUserId] });

  return locale;
};
