import { useEffect, useRef } from 'react';

/**
 * Returns focus to a section's Edit action when its edit mode closes. The
 * focused control of the edit mode unmounts, so focus would drop to the page.
 */
export const useEditActionFocus = ({
  isEditing,
  onEditingChange,
}: {
  isEditing: boolean;
  onEditingChange: (isEditing: boolean) => void;
}) => {
  const editActionRef = useRef<HTMLButtonElement>(null);
  const shouldFocusRef = useRef(false);

  useEffect(() => {
    if (!isEditing && shouldFocusRef.current) {
      shouldFocusRef.current = false;
      editActionRef.current?.focus();
    }
  }, [isEditing]);

  const closeEditing = () => {
    shouldFocusRef.current = true;
    onEditingChange(false);
  };

  return { editActionRef, closeEditing };
};
