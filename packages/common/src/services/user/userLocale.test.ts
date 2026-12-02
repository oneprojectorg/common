import { TestProfileUserDataManager } from '@op/common/testing';
import { db, eq, sql } from '@op/db/client';
import { users } from '@op/db/schema';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { NotFoundError, ValidationError } from '../../utils/error';
import {
  applyInitialUserLocale,
  getUserLocale,
  setUserLocale,
} from './userLocale';

const readStoredLocale = async (authUserId: string) => {
  const [row] = await db
    .select({ locale: users.locale })
    .from(users)
    .where(eq(users.authUserId, authUserId))
    .limit(1);
  return row?.locale;
};

describe.concurrent('userLocale', () => {
  it('given a member who never picked a language, when read, then the row holds null and the locale resolves to en', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    await expect(getUserLocale({ authUserId })).resolves.toBe('en');
    await expect(readStoredLocale(authUserId)).resolves.toBeNull();
  });

  it('given a member picks Arabic, when the row is read back, then it stores ar and the locale resolves to ar', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    await expect(setUserLocale({ authUserId, locale: 'ar' })).resolves.toBe(
      'ar',
    );

    await expect(getUserLocale({ authUserId })).resolves.toBe('ar');
    await expect(readStoredLocale(authUserId)).resolves.toBe('ar');
  });

  it('given an unsupported locale, when a member tries to store it, then the write is rejected and the row stays null', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    await expect(
      setUserLocale({ authUserId, locale: 'xx' }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(readStoredLocale(authUserId)).resolves.toBeNull();
  });

  it('given a stored locale the platform no longer supports, when read, then the locale resolves to en', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    // setUserLocale refuses unsupported values, so write raw SQL to simulate
    // a value stored before a locale was dropped from SUPPORTED_LOCALES.
    await db
      .update(users)
      .set({ locale: sql`'xx'` })
      .where(eq(users.authUserId, authUserId));

    await expect(getUserLocale({ authUserId })).resolves.toBe('en');
  });

  it('given a member with no locale, when an initial locale is applied, then it is stored and reported as applied', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    await expect(
      applyInitialUserLocale({ authUserId, locale: 'es' }),
    ).resolves.toEqual({ applied: true, locale: 'es' });
    await expect(readStoredLocale(authUserId)).resolves.toBe('es');
  });

  it('given a member who already chose a language, when another initial locale arrives, then the stored one wins', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();
    await setUserLocale({ authUserId, locale: 'ar' });

    await expect(
      applyInitialUserLocale({ authUserId, locale: 'es' }),
    ).resolves.toEqual({ applied: false, locale: 'ar' });
    await expect(readStoredLocale(authUserId)).resolves.toBe('ar');
  });

  it('given a retried apply of the same locale, when the first attempt already wrote it, then the retry still reports applied', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    // An Inngest step whose result is lost after the UPDATE commits re-runs
    // with the same input; the retry must reach the first attempt's result.
    await expect(
      applyInitialUserLocale({ authUserId, locale: 'es' }),
    ).resolves.toEqual({ applied: true, locale: 'es' });
    await expect(
      applyInitialUserLocale({ authUserId, locale: 'es' }),
    ).resolves.toEqual({ applied: true, locale: 'es' });
    await expect(readStoredLocale(authUserId)).resolves.toBe('es');
  });

  it('given an unsupported initial locale, when it is applied, then the write is rejected', async ({
    task,
    onTestFinished,
  }) => {
    const testData = new TestProfileUserDataManager(task.id, onTestFinished);
    const { authUserId } = await testData.createStandaloneUser();

    await expect(
      applyInitialUserLocale({ authUserId, locale: 'xx' }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(readStoredLocale(authUserId)).resolves.toBeNull();
  });

  it('given an unknown user, when the locale is read or written, then both ops report not found', async () => {
    const unknownAuthUserId = randomUUID();

    await expect(
      getUserLocale({ authUserId: unknownAuthUserId }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      setUserLocale({ authUserId: unknownAuthUserId, locale: 'es' }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      applyInitialUserLocale({ authUserId: unknownAuthUserId, locale: 'es' }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
