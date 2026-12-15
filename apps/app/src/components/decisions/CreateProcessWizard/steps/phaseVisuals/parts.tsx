import { cn } from '@op/sense/lib/utils';

import styles from './phaseVisuals.module.css';

export function Cursor({ className }: { className?: string }) {
  return (
    <svg
      className={cn(styles.cursor, className)}
      width="26"
      height="30"
      viewBox="0 0 26 30"
    >
      <path className={styles.cursorPath} d="M3 2l19 11-8.5 2.2L9 24z" />
    </svg>
  );
}

export function CheckMark({
  size,
  className,
}: {
  size: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}
