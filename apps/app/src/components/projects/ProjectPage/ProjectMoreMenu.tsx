import type { ProjectWithAccess } from '@op/api/encoders';
import { logger } from '@op/logging/client';
import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { toast } from '@op/sense/Toast';
import type { ReactNode, Ref } from 'react';
import { LuEllipsis, LuLink } from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import { trackProjectLinkCopied } from './projectAnalytics';

/** The More menu on the cover band. Copy link is for everyone. */
export const ProjectMoreMenu = ({
  project,
  triggerRef,
  children,
}: {
  project: ProjectWithAccess;
  /** The trigger button, for a dialog that returns focus to it. Omit for none. */
  triggerRef?: Ref<HTMLButtonElement>;
  /** Menu items after Copy link, for example the ones for an editor. Omit for none. */
  children?: ReactNode;
}) => {
  const t = useTranslations('projects.page');

  const handleCopyLink = async () => {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';

    try {
      await navigator.clipboard.writeText(url.toString());
      trackProjectLinkCopied({ projectId: project.id });
      toast(t('linkCopied'));
    } catch (error) {
      logger.warn('Project link copy failed', { error, projectId: project.id });
      toast.error(t('linkCopyFailed'));
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            ref={triggerRef}
            variant="ghost"
            size="icon"
            aria-label={t('moreMenuLabel')}
            className="text-current hover:text-foreground aria-expanded:text-foreground"
          />
        }
      >
        <LuEllipsis aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem onClick={handleCopyLink}>
          <LuLink aria-hidden />
          {t('copyLinkAction')}
        </DropdownMenuItem>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
