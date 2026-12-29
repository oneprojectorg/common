import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import { cn } from '@op/sense/lib/utils';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { LuLink } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import {
  ProjectSideCard,
  ProjectSideGroup,
  ProjectSideSection,
} from './ProjectSideSection';
import { getSafeWebsiteUrl, isAboutSectionShown } from './projectPageSections';

/**
 * The About section: description, amount, categories and link. Amount and
 * categories exist only for a project from a decision process.
 */
export const ProjectAboutCard = ({
  description,
  website,
  amount,
  categories = [],
  canEdit,
  action,
}: {
  description: string | null;
  website: string | null;
  /** The formatted amount. Omit for none. */
  amount?: string;
  /** Category names. Omit for none. */
  categories?: Array<string>;
  canEdit: boolean;
  /** Shown at the end of the title row, for example the Edit link. Omit for none. */
  action?: ReactNode;
}) => {
  const t = useTranslations('projects.page');
  const tRoot = useTranslations();

  const trimmedDescription = description?.trim() ?? '';
  const websiteUrl = getSafeWebsiteUrl(website);
  const hasContent =
    trimmedDescription !== '' ||
    websiteUrl !== null ||
    amount !== undefined ||
    categories.length > 0;

  if (!isAboutSectionShown({ hasContent, canEdit })) {
    return null;
  }

  return (
    <ProjectSideSection title={t('aboutHeading')} action={action}>
      <ProjectSideCard>
        {hasContent ? null : (
          <p className="text-base text-muted-foreground">{t('aboutEmpty')}</p>
        )}
        {trimmedDescription ? (
          <ProjectSideGroup label={tRoot('Description')}>
            <ProjectDescription text={trimmedDescription} />
          </ProjectSideGroup>
        ) : null}
        {amount !== undefined ? (
          <ProjectSideGroup label={tRoot('Amount')}>
            <p className="text-base">{amount}</p>
          </ProjectSideGroup>
        ) : null}
        {categories.length > 0 ? (
          <ProjectSideGroup label={t('categoryLabel')}>
            <ul className="flex flex-wrap gap-1">
              {categories.map((category) => (
                <li key={category}>
                  <Badge variant="secondary">
                    <bdi>{category}</bdi>
                  </Badge>
                </li>
              ))}
            </ul>
          </ProjectSideGroup>
        ) : null}
        {websiteUrl && website ? (
          <ProjectSideGroup label={t('linkLabel')}>
            <p className="flex min-h-8 items-center gap-2.5 text-base">
              <LuLink aria-hidden className="size-5 shrink-0 text-primary" />
              <Button
                variant="link"
                size="inline"
                nativeButton={false}
                role={undefined}
                render={
                  <a
                    href={websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
                className="min-w-0 shrink justify-start text-start font-normal break-all whitespace-normal"
              >
                <bdi className="min-w-0">{website}</bdi>
              </Button>
            </p>
          </ProjectSideGroup>
        ) : null}
      </ProjectSideCard>
    </ProjectSideSection>
  );
};

/** The description, clamped to six lines with a toggle when it overflows. */
const ProjectDescription = ({ text }: { text: string }) => {
  const t = useTranslations('projects.page');
  const descriptionId = useId();
  const [node, setNode] = useState<HTMLParagraphElement | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    if (!node || isExpanded) {
      return;
    }

    const measure = () =>
      setIsOverflowing(node.scrollHeight > node.clientHeight);
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(node);

    return () => observer.disconnect();
  }, [node, isExpanded, text]);

  return (
    <div className="flex flex-col items-start gap-1">
      <p
        ref={setNode}
        id={descriptionId}
        dir="auto"
        className={cn(
          'w-full text-base whitespace-pre-line ltr:text-left rtl:text-right',
          !isExpanded && 'line-clamp-6',
        )}
      >
        {text}
      </p>
      {isOverflowing || isExpanded ? (
        <Button
          variant="link"
          size="inline"
          aria-expanded={isExpanded}
          aria-controls={descriptionId}
          onClick={() => setIsExpanded((expanded) => !expanded)}
        >
          {isExpanded ? t('showLessAction') : t('readMoreAction')}
        </Button>
      ) : null}
    </div>
  );
};
