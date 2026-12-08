import { TestTranslationDataManager } from '@op/common/testing';
import { mockTranslateText } from '@op/common/testing/mocks/deepl';
import { db, inArray } from '@op/db/client';
import { contentTranslations } from '@op/db/schema';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  translateSmsAttestation,
  translateSmsProposalInfo,
  translateSmsProposalTitles,
  translateSmsTexts,
} from './translateSmsContent';

const cleanupKeys = (
  onTestFinished: (fn: () => Promise<void>) => void,
  keys: string[],
) => {
  onTestFinished(async () => {
    await db
      .delete(contentTranslations)
      .where(inArray(contentTranslations.contentKey, keys));
  });
};

beforeEach(() => {
  mockTranslateText.mockClear();
});

describe('translateSmsTexts', () => {
  it('given an English reader, then the source texts come back and the provider stays untouched', async ({
    task,
  }) => {
    const key = `sms-test:${task.id}:en`;
    const texts = await translateSmsTexts({
      entries: [{ contentKey: key, text: 'Crosswalk lighting' }],
      locale: 'en',
    });
    expect(texts).toEqual({ [key]: 'Crosswalk lighting' });
    expect(mockTranslateText).not.toHaveBeenCalled();
  });

  it('given an Arabic reader, then the entries translate and land in the cache under the Arabic locale', async ({
    task,
    onTestFinished,
  }) => {
    const key = `sms-test:${task.id}:ar`;
    cleanupKeys(onTestFinished, [key]);
    const texts = await translateSmsTexts({
      entries: [{ contentKey: key, text: 'Crosswalk lighting' }],
      locale: 'ar',
    });
    expect(texts).toEqual({ [key]: '[ES] Crosswalk lighting' });
    const rows = await db
      .select()
      .from(contentTranslations)
      .where(inArray(contentTranslations.contentKey, [key]));
    expect(rows).toMatchObject([{ targetLocale: 'AR' }]);
  });

  it('given a Somali reader and no OpenL key, then the source texts come back', async ({
    task,
    onTestFinished,
  }) => {
    vi.stubEnv('OPENL_RAPIDAPI_KEY', '');
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const key = `sms-test:${task.id}:so`;
    const texts = await translateSmsTexts({
      entries: [{ contentKey: key, text: 'Crosswalk lighting' }],
      locale: 'so',
    });
    expect(texts).toEqual({ [key]: 'Crosswalk lighting' });
  });

  it('given a Spanish reader, then the entries translate through the provider and land in the cache', async ({
    task,
    onTestFinished,
  }) => {
    const key = `sms-test:${task.id}:fresh`;
    cleanupKeys(onTestFinished, [key]);
    const texts = await translateSmsTexts({
      entries: [{ contentKey: key, text: 'Crosswalk lighting' }],
      locale: 'es',
    });
    expect(texts).toEqual({ [key]: '[ES] Crosswalk lighting' });
    const rows = await db
      .select()
      .from(contentTranslations)
      .where(inArray(contentTranslations.contentKey, [key]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      targetLocale: 'ES',
      translated: '[ES] Crosswalk lighting',
    });
  });

  it('given a cached translation, then it is used and the provider stays untouched', async ({
    task,
    onTestFinished,
  }) => {
    const key = `sms-test:${task.id}:cached`;
    const manager = new TestTranslationDataManager(onTestFinished);
    await manager.seedTranslation({
      contentKey: key,
      sourceText: 'Crosswalk lighting',
      translatedText: '[ES-CACHED] Cruce peatonal',
      sourceLocale: 'en',
      targetLocale: 'ES',
    });
    const texts = await translateSmsTexts({
      entries: [{ contentKey: key, text: 'Crosswalk lighting' }],
      locale: 'es',
    });
    expect(texts).toEqual({ [key]: '[ES-CACHED] Cruce peatonal' });
    expect(mockTranslateText).not.toHaveBeenCalled();
  });

  it('given the provider fails, then the source texts come back', async ({
    task,
  }) => {
    mockTranslateText.mockImplementationOnce(() => {
      throw new Error('deepl down');
    });
    const key = `sms-test:${task.id}:down`;
    const texts = await translateSmsTexts({
      entries: [{ contentKey: key, text: 'Crosswalk lighting' }],
      locale: 'es',
    });
    expect(texts).toEqual({ [key]: 'Crosswalk lighting' });
  });

  it('given an empty text, then it comes back as it is and never reaches the provider', async ({
    task,
  }) => {
    const key = `sms-test:${task.id}:empty`;
    const texts = await translateSmsTexts({
      entries: [{ contentKey: key, text: '  ' }],
      locale: 'es',
    });
    expect(texts).toEqual({ [key]: '  ' });
    expect(mockTranslateText).not.toHaveBeenCalled();
  });
});

describe('translateSmsProposalTitles', () => {
  it('keys each title by its proposal id so the cache is shared with the web', async ({
    task,
    onTestFinished,
  }) => {
    const id = `p-${task.id}`;
    cleanupKeys(onTestFinished, [`proposal:${id}:title`]);
    const titles = await translateSmsProposalTitles({
      proposals: [{ id, title: 'Bike lane' }],
      locale: 'es',
    });
    expect(titles).toEqual({ [id]: '[ES] Bike lane' });
    const rows = await db
      .select()
      .from(contentTranslations)
      .where(inArray(contentTranslations.contentKey, [`proposal:${id}:title`]));
    expect(rows).toHaveLength(1);
  });
});

describe('translateSmsProposalInfo', () => {
  it('translates the title and the summary and keeps a null summary null', async ({
    task,
    onTestFinished,
  }) => {
    const id = `pi-${task.id}`;
    cleanupKeys(onTestFinished, [
      `proposal:${id}:title`,
      `proposal:${id}:summary`,
    ]);
    const translated = await translateSmsProposalInfo({
      proposal: {
        id,
        code: 101,
        title: 'Crosswalk lighting',
        cost: '$85,000',
        summary: 'A lit crosswalk.',
      },
      locale: 'es',
    });
    expect(translated).toEqual({
      id,
      code: 101,
      title: '[ES] Crosswalk lighting',
      cost: '$85,000',
      summary: '[ES] A lit crosswalk.',
    });

    const untouched = await translateSmsProposalInfo({
      proposal: {
        id,
        code: 101,
        title: 'Crosswalk lighting',
        cost: null,
        summary: null,
      },
      locale: 'es',
    });
    expect(untouched.summary).toBeNull();
  });
});

describe('translateSmsAttestation', () => {
  it('translates the attestation under an enrolment key', async ({
    task,
    onTestFinished,
  }) => {
    const instanceId = `i-${task.id}`;
    cleanupKeys(onTestFinished, [`enrolment:${instanceId}:attestation`]);
    await expect(
      translateSmsAttestation({
        instanceId,
        attestation: 'I affirm that I live here.',
        locale: 'es',
      }),
    ).resolves.toBe('[ES] I affirm that I live here.');
  });
});
