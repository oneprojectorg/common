import { PROJECT_NAME_MAX_LENGTH } from '@op/common/client';
import { Textarea } from '@op/sense/Textarea';
import { cn } from '@op/sense/lib/utils';
import { useEffect, useRef } from 'react';

import { useTranslations } from '@/lib/i18n';

import { flattenLineBreaks, getTitleKeyAction } from './projectEdit';

/**
 * The project name as a field, in place of the h1 text. Enter is Done and
 * Escape cancels. A pasted line break becomes a space.
 */
export const ProjectNameField = ({
  value,
  onChange,
  onDone,
  onCancel,
  hasCover,
}: {
  value: string;
  onChange: (value: string) => void;
  onDone: () => void;
  onCancel: () => void;
  /** The band shows a cover photo, so the field's hover and focus fill are light. */
  hasCover: boolean;
}) => {
  const t = useTranslations('projects.edit');
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  // Focus the name with the caret at the end when the field opens.
  useEffect(() => {
    const field = fieldRef.current;
    if (!field) {
      return;
    }
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, []);

  // Edited in place like the h1: no box, only a light fill. The wrapper's
  // negative margin lets that fill reach past the text column.
  return (
    <div className="-mx-2">
      <Textarea
        ref={fieldRef}
        unstyled
        rows={1}
        spellCheck={false}
        value={value}
        maxLength={PROJECT_NAME_MAX_LENGTH}
        aria-label={t('nameLabel')}
        placeholder={t('namePlaceholder')}
        className={cn(
          'w-full rounded-md bg-transparent px-2 text-balance text-inherit transition-colors placeholder:text-current placeholder:opacity-50 motion-reduce:transition-none',
          hasCover
            ? 'hover:bg-hero-foreground/10 focus:bg-hero-foreground/15'
            : 'hover:bg-foreground/5 focus:bg-foreground/5',
        )}
        onChange={(event) => onChange(flattenLineBreaks(event.target.value))}
        onKeyDown={(event) => {
          const action = getTitleKeyAction({
            key: event.key,
            isComposing: event.nativeEvent.isComposing,
            keyCode: event.keyCode,
          });
          if (action === 'done') {
            event.preventDefault();
            onDone();
          } else if (action === 'cancel') {
            event.preventDefault();
            onCancel();
          }
        }}
      />
    </div>
  );
};
