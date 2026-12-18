/**
 * Announces a running save to assistive technology. Keep it mounted outside
 * the button, so the region exists before the text changes and the text does
 * not become part of the button's name.
 */
export const PendingStatus = ({
  isPending,
  label,
}: {
  isPending: boolean;
  /** The text read while the action runs, for example "Saving". */
  label: string;
}) => (
  <span aria-live="polite" className="sr-only">
    {isPending ? label : ''}
  </span>
);
