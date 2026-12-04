'use client';

import { Button } from '@op/sense/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@op/sense/DropdownMenu';
import { cn } from '@op/sense/lib/utils';
import type { ReactNode, Ref } from 'react';
import type { IconType } from 'react-icons';
import {
  LuCircleCheck,
  LuListChecks,
  LuPlus,
  LuStar,
  LuType,
} from 'react-icons/lu';

import { useTranslations } from '@/lib/i18n';

import type { RubricCriterionType } from '../rubricTemplate';
import { RUBRIC_TYPES, RUBRIC_TYPE_LABEL } from './RubricFieldBasics';

const TYPE_ICON: Partial<Record<RubricCriterionType, IconType>> = {
  scored: LuStar,
  yes_no: LuCircleCheck,
  single_select: LuListChecks,
  long_text: LuType,
};

/** Adding a field asks for its type first, so the new row arrives ready to name. */
export function RubricAddFieldMenu({
  ref,
  isPrimary = false,
  onAdd,
  children,
}: {
  ref: Ref<HTMLButtonElement>;
  /** The one way in from an empty form is filled; under a list it is outlined. */
  isPrimary?: boolean;
  onAdd: (type: RubricCriterionType) => void;
  /** More items, after the types. */
  children?: ReactNode;
}) {
  const t = useTranslations();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            ref={ref}
            variant={isPrimary ? 'default' : 'outline'}
            className={cn(!isPrimary && 'w-full')}
          />
        }
      >
        <LuPlus className="size-4" aria-hidden />
        {t('decisions.processAdmin.rubricAddField')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center">
        {RUBRIC_TYPES.map((type) => {
          const Icon = TYPE_ICON[type];
          const label = RUBRIC_TYPE_LABEL[type];
          return (
            <DropdownMenuItem key={type} onClick={() => onAdd(type)}>
              {Icon ? <Icon className="size-4" aria-hidden /> : null}
              {label ? t(label) : null}
            </DropdownMenuItem>
          );
        })}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
