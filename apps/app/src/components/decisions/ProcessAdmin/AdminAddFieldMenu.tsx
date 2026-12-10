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
import { LuPlus } from 'react-icons/lu';

import { AlreadyAddedHint } from './AdminFieldBasics';

export interface AdminAddFieldOption {
  id: string;
  icon: IconType;
  label: string;
  /** A field the form holds only one of, and already has. */
  isTaken?: boolean;
  onSelect: () => void;
}

/** Adding a field asks for its type first, so the new row arrives ready to name. */
export function AdminAddFieldMenu({
  ref,
  label,
  options,
  isPrimary = false,
  children,
}: {
  ref: Ref<HTMLButtonElement>;
  label: string;
  options: AdminAddFieldOption[];
  /** The one way in from an empty form is filled and centred; under a list it is outlined and full width. */
  isPrimary?: boolean;
  /** Items after the options. */
  children?: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            ref={ref}
            data-slot="admin-add-field"
            variant={isPrimary ? 'default' : 'outline'}
            className={cn(!isPrimary && 'w-full')}
          >
            <LuPlus aria-hidden />
            {label}
          </Button>
        }
      />
      <DropdownMenuContent align={isPrimary ? 'center' : 'start'}>
        {options.map(
          ({ id, icon: Icon, label: optionLabel, isTaken, onSelect }) => (
            <DropdownMenuItem key={id} disabled={isTaken} onClick={onSelect}>
              <Icon aria-hidden />
              {optionLabel}
              {isTaken && <AlreadyAddedHint />}
            </DropdownMenuItem>
          ),
        )}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
