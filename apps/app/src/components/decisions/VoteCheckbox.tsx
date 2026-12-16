'use client';

import { Checkbox } from '@op/sense/Checkbox';
import { RankCheckbox } from '@op/sense/RankCheckbox';
import { cn } from '@op/sense/lib/utils';
import type { ComponentProps } from 'react';

/** The ballot toggle on a card: a round checkbox, numbered on a ranked vote. */
export const VoteCheckbox = ({
  ranked,
  rank,
  className,
  ...props
}: ComponentProps<typeof RankCheckbox> & { ranked: boolean }) => {
  // One component for the whole ranked vote, so picking doesn't remount it.
  if (ranked) {
    return <RankCheckbox rank={rank} className={className} {...props} />;
  }

  // TODO(sense-migration): sense Checkbox has no shape="circle"/borderColor;
  // approximated with rounded-full — revisit against Figma vote design.
  return <Checkbox {...props} className={cn('rounded-full', className)} />;
};
