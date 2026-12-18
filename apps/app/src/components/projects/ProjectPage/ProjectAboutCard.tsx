import { Badge } from '@op/sense/Badge';
import { Button } from '@op/sense/Button';
import { Card, CardContent } from '@op/sense/Card';
import { cn } from '@op/sense/lib/utils';
import { useEffect, useId, useState } from 'react';
import { LuLink } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { ProjectSideGroup, ProjectSideSection } from './ProjectSideSection';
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
}: {
  description: string | null;
  website: string | null;
  /** The formatted amount. Omit for none. */
  amount?: string;
  /** Category names. Omit for none. */
  categories?: Array<string>;
  canEdit: boolean;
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
    <ProjectSideSection title={t('aboutHeading')}>
      <Card size="sm">
        <CardContent className="flex flex-col gap-4">
          {hasContent ? null : (
            <p className="text-sm text-muted-foreground">{t('aboutEmpty')}</p>
          )}
          {trimmedDescription ? (
            <ProjectSideGroup label={tRoot('Description')}>
              <ProjectDescription text={trimmedDescription} />
            </ProjectSideGroup>
          ) : null}
          {amount !== undefined ? (
            <ProjectSideGroup label={tRoot('Amount')}>
              <p className="text-sm">{amount}</p>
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
              <p className="flex items-start gap-2 text-sm">
                <LuLink aria-hidden className="mt-0.5 size-4 shrink-0" />
                <a
                  href={websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 break-all text-primary underline underline-offset-4"
                >
                  <bdi>{website}</bdi>
                </a>
              </p>
            </ProjectSideGroup>
          ) : null}
        </CardContent>
      </Card>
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
          'w-full text-sm whitespace-pre-line ltr:text-left rtl:text-right',
          !isExpanded && 'line-clamp-6',
        )}
      >
        {text}
      </p>
      {isOverflowing || isExpanded ? (
        <Button
          variant="link"
          size="sm"
          className="h-auto px-0"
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
