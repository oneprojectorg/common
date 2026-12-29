import type { ReactNode } from 'react';
import { LuLoaderCircle } from 'react-icons/lu';

/**
 * A button's icon, or a spinner while its action runs. The button keeps focus
 * because it is not disabled; set `aria-busy` on it and guard the press.
 */
export const PendingIcon = ({
  isPending,
  children,
}: {
  isPending: boolean;
  children: ReactNode;
}) =>
  isPending ? (
    <LuLoaderCircle
      aria-hidden
      data-icon="inline-start"
      className="animate-spin motion-reduce:animate-none"
    />
  ) : (
    children
  );
