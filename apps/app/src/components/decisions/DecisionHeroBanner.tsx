import { getPublicUrl } from '@/utils';
import Image from 'next/image';
import { ReactNode } from 'react';

/**
 * Wraps a phase page's top banner with the admin-uploaded hero image — the
 * same blurred-photo + dark-scrim treatment as the overview hero
 * (OverviewHero in DecisionOverview.tsx, which shares
 * DecisionHeroBackgroundImage). With an image the banner is at least 21:9 of
 * its width, its content centred in that height; without one it is only as
 * tall as its content.
 */
export function DecisionHeroBanner({
  heroImagePath,
  children,
}: {
  /** Stored storage path of the admin-uploaded hero image, if any. */
  heroImagePath?: string;
  children: ReactNode;
}) {
  const heroImageUrl = getPublicUrl(heroImagePath);

  return (
    <section className="relative grid w-full overflow-hidden bg-muted">
      {heroImageUrl ? (
        <>
          <DecisionHeroBackgroundImage imageUrl={heroImageUrl} />
          {/* Holds the banner to at least 21:9 of its width. A sibling in
              the content's grid cell and not `aspect-ratio` on the section,
              which clips its overflow and so would cut off taller content. */}
          <div
            aria-hidden="true"
            className="col-start-1 row-start-1 aspect-21/9"
          />
        </>
      ) : null}
      <div className="relative z-10 col-start-1 row-start-1 flex min-w-0 flex-col justify-center">
        {children}
      </div>
    </section>
  );
}

/**
 * The hero banner background: blurred full-bleed photo behind a dark scrim.
 * Must sit inside a `relative overflow-hidden` container; the container's
 * content needs `relative z-10` to stay above the scrim.
 */
export function DecisionHeroBackgroundImage({
  imageUrl,
}: {
  imageUrl: string;
}) {
  return (
    <>
      <Image
        src={imageUrl}
        alt=""
        fill
        // 6px blur per design; scale-105 hides the translucent rim the blur
        // pulls in at the edges (the container clips the overflow).
        className="scale-105 object-cover blur-[6px]"
        // The banner is above the fold — opt out of lazy-loading.
        priority
      />
      {/* Dark scrim so the white banner text stays legible over arbitrary
          photos. */}
      <div aria-hidden="true" className="absolute inset-0 bg-foreground/50" />
    </>
  );
}
