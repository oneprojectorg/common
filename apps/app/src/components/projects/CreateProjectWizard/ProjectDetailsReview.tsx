'use client';

import { Button } from '@op/sense/Button';
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@op/sense/Item';
import { LuLink, LuPencil } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import type { ProjectDetails } from './flow';

/**
 * The prefilled details as a closed card: the cover, the name, the
 * description and the link. "Edit details" opens them as fields.
 */
export function ProjectDetailsReview({
  details,
  onEdit,
  disabled,
}: {
  details: Pick<ProjectDetails, 'name' | 'description' | 'website' | 'cover'>;
  onEdit: () => void;
  disabled: boolean;
}) {
  const t = useTranslations('projects.fromProposal');
  const website = details.website.trim();

  return (
    <div className="flex flex-col gap-2">
      <Item
        variant="outline"
        className="flex-col items-stretch gap-4 bg-background shadow-2xs md:flex-row md:items-start"
      >
        {details.cover ? (
          <ItemMedia
            variant="image"
            className="aspect-21/9 size-auto w-full rounded-lg border md:aspect-3/2 md:w-28"
          >
            <img src={details.cover.previewUrl} alt="" />
          </ItemMedia>
        ) : null}
        <ItemContent className="min-w-0">
          <ItemTitle className="line-clamp-none">
            <bdi>{details.name}</bdi>
          </ItemTitle>
          {details.description ? (
            <ItemDescription
              dir="auto"
              className="line-clamp-3 whitespace-pre-line ltr:text-left rtl:text-right"
            >
              {details.description}
            </ItemDescription>
          ) : null}
          {website ? (
            <span className="flex items-center gap-2 text-base">
              <LuLink
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              <bdi className="truncate text-primary" dir="ltr">
                {website}
              </bdi>
            </span>
          ) : null}
        </ItemContent>
      </Item>
      <div>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          onClick={onEdit}
          className="-ms-3 text-primary"
        >
          <LuPencil aria-hidden />
          {t('editDetailsAction')}
        </Button>
      </div>
    </div>
  );
}
