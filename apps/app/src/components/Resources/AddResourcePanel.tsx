'use client';

import { Button } from '@op/sense/Button';
import { Header3 } from '@op/sense/Header';
import { ToggleGroup, ToggleGroupItem } from '@op/sense/ToggleGroup';
import { useState } from 'react';
import { LuFile, LuLink, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { AddResourceDocumentForm } from './AddResourceDocumentForm';
import { AddResourceLinkForm } from './AddResourceLinkForm';

type ResourceType = 'link' | 'document';

export const AddResourcePanel = ({
  profileId,
  onClose,
}: {
  profileId: string;
  onClose: () => void;
}) => {
  const t = useTranslations();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between p-4 sm:p-6">
        <Header3>{t('resources.addPanelTitle')}</Header3>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onClose}
          aria-label={t('Close')}
        >
          <LuX className="size-4" />
        </Button>
      </div>
      <AddResourceForms profileId={profileId} onClose={onClose} />
    </div>
  );
};

/** The link-or-document toggle and its form, without a heading. */
export const AddResourceForms = ({
  profileId,
  onClose,
  onAdded = onClose,
}: {
  profileId: string;
  onClose: () => void;
  onAdded?: () => void;
}) => {
  const t = useTranslations();
  const [selectedResourceType, setSelectedResourceType] =
    useState<ResourceType>('link');

  return (
    <>
      <div className="shrink-0 px-4 py-2 sm:px-6">
        <ToggleGroup
          className="w-full"
          aria-label={t('resources.typeLabel')}
          spacing={0}
          value={[selectedResourceType]}
          onValueChange={(value) => {
            const [next] = value;
            if (next === 'link' || next === 'document') {
              setSelectedResourceType(next);
            }
          }}
        >
          <ToggleGroupItem variant={'outline'} value="link" className="flex-1">
            <LuLink className="size-4" />
            {t('resources.typeLink')}
          </ToggleGroupItem>
          <ToggleGroupItem
            variant={'outline'}
            value="document"
            className="flex-1"
          >
            <LuFile className="size-4" />
            {t('resources.typeDocument')}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">
        {selectedResourceType === 'link' ? (
          <AddResourceLinkForm
            profileId={profileId}
            onSuccess={onAdded}
            onCancel={onClose}
          />
        ) : (
          <AddResourceDocumentForm
            profileId={profileId}
            onSuccess={onAdded}
            onCancel={onClose}
          />
        )}
      </div>
    </>
  );
};
