import { NativeSelect, NativeSelectOption } from '@op/sense/NativeSelect';
import { cn } from '@op/sense/lib/utils';

/** The phase select in the composer bar: stay, move to a phase, hold or drop. */
export const ProjectUpdateStatusSelect = ({
  label,
  options,
  value,
  onChange,
  className,
}: {
  /** The accessible name of the select. */
  label: string;
  options: Array<{ id: string; label: string }>;
  /** The id of the selected option. */
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) => (
  <NativeSelect
    size="sm"
    aria-label={label}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    className={cn('text-foreground', className)}
  >
    {options.map((option) => (
      <NativeSelectOption key={option.id} value={option.id}>
        {option.label}
      </NativeSelectOption>
    ))}
  </NativeSelect>
);
