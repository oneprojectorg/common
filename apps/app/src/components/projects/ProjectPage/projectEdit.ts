import type { ProjectWithAccess } from '@op/api/encoders';
import {
  type UpdateProjectInput,
  updateProjectInputSchema,
} from '@op/common/client';

/** The side column sections and the cover band that have an edit mode. */
export type ProjectEditSection = 'hero' | 'location' | 'about' | 'stewards';

/** What a section needs to enter and leave its edit mode. */
export interface ProjectEditProps {
  isEditing: boolean;
  /** False while another section is in edit mode: hide the Edit action. */
  canStartEditing: boolean;
  onEditingChange: (isEditing: boolean) => void;
}

type ProjectRemoveItem = 'remove' | 'archive' | 'unavailable';

type AboutFieldError = 'linkInvalid';

type AboutUpdate =
  | {
      ok: true;
      changes: Pick<UpdateProjectInput, 'description' | 'website'>;
    }
  | {
      ok: false;
      errors: { website: AboutFieldError };
    };

/**
 * The new name from the title field, or undefined when nothing changes. An
 * empty title keeps the old name.
 */
export const getRenamedName = ({
  value,
  currentName,
}: {
  value: string;
  currentName: string;
}): string | undefined => {
  const name = flattenLineBreaks(value).trim();

  return name === '' || name === currentName ? undefined : name;
};

/** A name is one line: a pasted line break becomes a space. */
export const flattenLineBreaks = (value: string): string =>
  value.replace(/[\r\n]+/g, ' ');

/**
 * The About changes to save. An empty field clears its value (null). A field
 * that did not change is left out, so the save does not overwrite it.
 */
export const getAboutUpdate = ({
  description,
  website,
  project,
}: {
  description: string;
  website: string;
  project: Pick<ProjectWithAccess, 'description' | 'website'>;
}): AboutUpdate => {
  const nextDescription = description.trim() || null;
  const nextWebsite = website.trim() || null;

  // The description field caps the length, so only the link can be invalid.
  if (
    nextWebsite !== null &&
    !updateProjectInputSchema.shape.website.safeParse(nextWebsite).success
  ) {
    return { ok: false, errors: { website: 'linkInvalid' } };
  }

  const changes: Pick<UpdateProjectInput, 'description' | 'website'> = {};
  if (nextDescription !== (project.description?.trim() || null)) {
    changes.description = nextDescription;
  }
  if (nextWebsite !== (project.website?.trim() || null)) {
    changes.website = nextWebsite;
  }

  return { ok: true, changes };
};

/**
 * The remove item in the More menu. A project with updates keeps its record,
 * so it offers Archive. When the updates read fails, Remove shows disabled.
 */
export const getProjectRemoveItem = (
  hasUpdates: boolean | 'unknown',
): ProjectRemoveItem => {
  if (hasUpdates === 'unknown') {
    return 'unavailable';
  }

  return hasUpdates ? 'archive' : 'remove';
};

/**
 * What a key press in the name field does. A key that ends an IME composition
 * does nothing. Safari reports that Enter with keyCode 229.
 */
export const getTitleKeyAction = ({
  key,
  isComposing,
  keyCode,
}: {
  key: string;
  isComposing: boolean;
  keyCode: number;
}): 'done' | 'cancel' | null => {
  if (isComposing || keyCode === 229) {
    return null;
  }
  if (key === 'Enter') {
    return 'done';
  }
  if (key === 'Escape') {
    return 'cancel';
  }

  return null;
};
