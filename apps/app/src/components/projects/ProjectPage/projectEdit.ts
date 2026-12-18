import type { ProjectWithAccess } from '@op/api/encoders';
import {
  PROJECT_DESCRIPTION_MAX_LENGTH,
  type UpdateProjectInput,
  updateProjectInputSchema,
} from '@op/common/client';

/** The side column sections and the cover band that have an edit mode. */
export type ProjectEditSection = 'hero' | 'location' | 'about';

type ProjectRemoveItem = 'remove' | 'archive';

type AboutFieldError = 'descriptionTooLong' | 'linkInvalid';

type AboutUpdate =
  | {
      ok: true;
      changes: Pick<UpdateProjectInput, 'description' | 'website'>;
    }
  | {
      ok: false;
      errors: Partial<Record<'description' | 'website', AboutFieldError>>;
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
  const name = value.trim();

  return name === '' || name === currentName ? undefined : name;
};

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

  const errors: Partial<Record<'description' | 'website', AboutFieldError>> =
    {};
  if (
    nextDescription !== null &&
    nextDescription.length > PROJECT_DESCRIPTION_MAX_LENGTH
  ) {
    errors.description = 'descriptionTooLong';
  }
  if (
    nextWebsite !== null &&
    !updateProjectInputSchema.shape.website.safeParse(nextWebsite).success
  ) {
    errors.website = 'linkInvalid';
  }
  if (errors.description || errors.website) {
    return { ok: false, errors };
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
 * so it offers Archive. When the updates read fails, Remove stays: the server
 * decides whether the delete is allowed.
 */
export const getProjectRemoveItem = ({
  canDelete,
  hasUpdates,
}: {
  canDelete: boolean;
  hasUpdates: boolean | 'unknown';
}): ProjectRemoveItem | null => {
  if (!canDelete) {
    return null;
  }

  return hasUpdates === true ? 'archive' : 'remove';
};

/** What a key press in the title field does. A name has no line breaks. */
export const getTitleKeyAction = (key: string): 'done' | 'cancel' | null => {
  if (key === 'Enter') {
    return 'done';
  }
  if (key === 'Escape') {
    return 'cancel';
  }

  return null;
};
