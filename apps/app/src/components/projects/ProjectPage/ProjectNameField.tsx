import { PROJECT_NAME_MAX_LENGTH } from '@op/common/client';
import { Textarea } from '@op/sense/Textarea';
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
}: {
  value: string;
  onChange: (value: string) => void;
  onDone: () => void;
  onCancel: () => void;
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

  // The field keeps its own light surface and dark text, also on a cover photo.
  return (
    <Textarea
      ref={fieldRef}
      unstyled
      rows={1}
      spellCheck={false}
      value={value}
      maxLength={PROJECT_NAME_MAX_LENGTH}
      aria-label={t('nameLabel')}
      placeholder={t('namePlaceholder')}
      className="w-full resize-none rounded-lg border border-input bg-background/90 px-3 py-1 text-foreground transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none"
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
  );
};
