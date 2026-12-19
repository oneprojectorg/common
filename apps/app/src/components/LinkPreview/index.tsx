'use client';

import { trpc } from '@op/api/client';
import { sanitizeUrl } from '@op/core/utils';
import { Spinner } from '@op/sense/Spinner';
import { cn } from '@op/sense/lib/utils';
import { memo, useMemo } from 'react';
import { LuGlobe, LuX } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { sanitizeEmbedHtml } from './sanitizeEmbedHtml';

/** `card`: a bordered card with the title, the description and a source line, and no image. */
export type LinkPreviewVariant = 'default' | 'card';

interface LinkPreviewProps {
  url: string;
  className?: string;
  onRemove?: () => void;
  /** Omit for the default preview with the image or the embed. */
  variant?: LinkPreviewVariant;
}

/**
 * Extracts the domain from a URL for display (e.g., "youtube.com")
 */
function getDomain(url: string): string {
  try {
    const hostname = new URL(url).hostname;
    // Remove www. prefix if present
    return hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export const LinkPreview = memo(
  ({ url, className, onRemove, variant = 'default' }: LinkPreviewProps) => {
    const t = useTranslations('editor');
    const {
      data: previewData,
      isLoading: loading,
      error,
    } = trpc.content.linkPreview.useQuery(
      { url },
      {
        enabled: !!url,
        retry: false,
      },
    );

    const domain = getDomain(url);
    const safeUrl = useMemo(() => sanitizeUrl(url), [url]);
    const embedHtml = useMemo(
      () => sanitizeEmbedHtml(previewData?.html),
      [previewData?.html],
    );

    if (variant === 'card') {
      const isPreviewShown = !loading && !error && !previewData?.error;

      return (
        <LinkPreviewCard
          href={safeUrl}
          domain={domain}
          title={isPreviewShown ? previewData?.meta?.title : undefined}
          description={
            isPreviewShown ? previewData?.meta?.description : undefined
          }
          className={className}
        />
      );
    }

    // Loading state: show card with spinner and domain
    if (loading) {
      return (
        <div
          className={cn(
            'overflow-hidden rounded border bg-white',
            'rounded-lg',
            className,
          )}
        >
          <div className="flex aspect-video w-full items-center justify-center bg-secondary">
            <Spinner className="size-8" />
          </div>
          <div className="border-t border-input px-4 py-3">
            <span className="text-sm text-muted-foreground">{domain}</span>
          </div>
        </div>
      );
    }

    // Error/fallback state: show URL as a simple link card
    if (error || !previewData || previewData.error) {
      return (
        <div
          className={cn(
            'overflow-hidden rounded border bg-white',
            'rounded-lg',
            className,
          )}
        >
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 p-4"
          >
            <LuGlobe className="size-5 shrink-0 text-muted-foreground" />
            <span className="truncate text-sm text-muted-foreground">
              {url}
            </span>
          </a>
        </div>
      );
    }

    const title = previewData.meta?.title;

    return (
      <div
        className={cn(
          'overflow-hidden rounded border bg-white',
          'group relative rounded-lg border-border bg-white',
          className,
        )}
      >
        {onRemove && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onRemove();
            }}
            className="absolute end-2 top-2 z-10 flex size-8 items-center justify-center rounded border border-border bg-white opacity-0 transition-opacity group-hover:opacity-100 hover:bg-secondary focus-visible:opacity-100"
            aria-label={t('removePreviewAction')}
          >
            <LuX className="size-4" />
          </button>
        )}
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block outline-none"
        >
          {embedHtml ? (
            // The embed scales to the card's width at the ratio the
            // sanitizer read off it, rather than to the 16:9 box the loading
            // and thumbnail states use — a player is nothing like a video.
            <div
              className="w-full [&_iframe]:h-auto [&_iframe]:w-full"
              dangerouslySetInnerHTML={{ __html: embedHtml }}
            />
          ) : previewData.thumbnail_url ? (
            <div className="aspect-video w-full">
              <img
                src={previewData.thumbnail_url}
                alt={title ?? ''}
                className="size-full object-cover"
              />
            </div>
          ) : null}
          <div className="px-4 py-4">
            <span className="text-sm">
              {title ?? domain}
              {title && (
                <>
                  {' '}
                  <span className="text-muted-foreground">· {domain}</span>
                </>
              )}
            </span>
          </div>
        </a>
      </div>
    );
  },
);

LinkPreview.displayName = 'LinkPreview';

const LinkPreviewCard = ({
  href,
  domain,
  title,
  description,
  className,
}: {
  href: string;
  domain: string;
  title?: string;
  description?: string;
  className?: string;
}) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    className={cn(
      'flex flex-col gap-1 rounded-lg border border-border p-4 text-base text-foreground no-underline outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
      className,
    )}
  >
    <span dir="auto" className="font-strong">
      {title ?? domain}
    </span>
    {description ? (
      <span dir="auto" className="text-muted-foreground">
        {description}
      </span>
    ) : null}
    <span className="mt-2 flex min-w-0 items-center gap-2 text-muted-foreground">
      <LuGlobe aria-hidden className="size-4 shrink-0" />
      <span dir="auto" className="truncate ltr:text-left rtl:text-right">
        {title ? `${title} · ${domain}` : domain}
      </span>
    </span>
  </a>
);
