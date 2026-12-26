import { NativeSelect, NativeSelectOption } from '@op/sense/NativeSelect';

import type { ProjectSteward } from './ProjectStewardLink';

/** The select of the steward organizations the person may post as. */
export const ProjectUpdateAuthorSelect = ({
  id,
  label,
  authors,
  value,
  onChange,
}: {
  /** Pass it when a `FieldLabel` names the select. */
  id?: string;
  /** The accessible name when no label is shown. Omit with `id`. */
  label?: string;
  authors: ProjectSteward[];
  /** The profile id of the chosen organization. */
  value: string;
  onChange: (authorProfileId: string) => void;
}) => (
  <NativeSelect
    id={id}
    size="sm"
    aria-label={label}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    className="shrink-0 text-foreground"
  >
    {authors.map(({ id: authorProfileId, name }) => (
      <NativeSelectOption
        key={authorProfileId}
        value={authorProfileId}
        dir="auto"
      >
        {name}
      </NativeSelectOption>
    ))}
  </NativeSelect>
);
