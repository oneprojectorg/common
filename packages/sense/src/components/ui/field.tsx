'use client';

import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { cva, type VariantProps } from 'class-variance-authority';
import { useMemo } from 'react';

import { cn } from '../../lib/utils';
import { Label } from './label';
import { Separator } from './separator';

function FieldSet({ className, ...props }: React.ComponentProps<'fieldset'>) {
  return (
    <fieldset
      data-slot="field-set"
      className={cn(
        'flex flex-col gap-4 has-[>[data-slot=checkbox-group]]:gap-3 has-[>[data-slot=radio-group]]:gap-3',
        className,
      )}
      {...props}
    />
  );
}

// The sizes are cva variants rather than `data-[variant=…]:` classes so a
// caller can override them: a data- variant compiles to an attribute selector,
// which out-specifies a plain class from className and can't be merged away.
// `data-variant` stays on the element — LabeledFieldSet selects siblings on it.
const fieldLegendVariants = cva('mb-1.5 font-strong', {
  variants: {
    variant: {
      legend: 'text-lg',
      label: 'text-base',
    },
  },
  defaultVariants: {
    variant: 'legend',
  },
});

function FieldLegend({
  className,
  variant = 'legend',
  ...props
}: React.ComponentProps<'legend'> & { variant?: 'legend' | 'label' }) {
  return (
    <legend
      data-slot="field-legend"
      data-variant={variant}
      className={cn(fieldLegendVariants({ variant }), className)}
      {...props}
    />
  );
}

function FieldGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="field-group"
      className={cn(
        'group/field-group @container/field-group flex w-full flex-col gap-5 data-[slot=checkbox-group]:gap-3 *:data-[slot=field-group]:gap-4',
        className,
      )}
      {...props}
    />
  );
}

const fieldVariants = cva(
  'group/field flex w-full gap-2 data-[invalid=true]:text-destructive',
  {
    variants: {
      orientation: {
        vertical: 'flex-col *:w-full [&>.sr-only]:w-auto',
        horizontal:
          'flex-row items-center has-[>[data-slot=field-content]]:items-start *:data-[slot=field-label]:flex-auto has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-1',
        responsive:
          'flex-col *:w-full @md/field-group:flex-row @md/field-group:items-center @md/field-group:*:w-auto @md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:*:data-[slot=field-label]:flex-auto [&>.sr-only]:w-auto @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-1',
      },
    },
    defaultVariants: {
      orientation: 'vertical',
    },
  },
);

function Field({
  className,
  orientation = 'vertical',
  ...props
}: React.ComponentProps<'div'> & VariantProps<typeof fieldVariants>) {
  return (
    <div
      role="group"
      data-slot="field"
      data-orientation={orientation}
      className={cn(fieldVariants({ orientation }), className)}
      {...props}
    />
  );
}

function FieldContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="field-content"
      className={cn(
        'group/field-content flex flex-1 flex-col gap-1.5',
        // Beside a switch, radio or checkbox, the description sits right under the label:
        // the label's 24px line-height already gives it room. The margin reset
        // stops the description's `nth-last-2` pull-up overlapping the label
        // when something (an error, say) follows it.
        'group-has-[>[role=switch],>[role=radio],>[role=checkbox]]/field:gap-0',
        // `nth-last-2` again so this out-specifies the pull-up, which the CSS emits later.
        'group-has-[>[role=switch],>[role=radio],>[role=checkbox]]/field:*:data-[slot=field-description]:nth-last-2:mt-0',
        className,
      )}
      {...props}
    />
  );
}

const fieldLabelVariants = cva(
  'group/field-label peer/field-label flex gap-2 group-data-[disabled=true]/field:opacity-50',
  {
    variants: {
      variant: {
        default: [
          'w-fit has-data-checked:border-primary/30 has-data-checked:bg-primary/5 has-[>[data-slot=field]]:rounded-lg has-[>[data-slot=field]]:border *:data-[slot=field]:p-2.5 dark:has-data-checked:border-primary/20 dark:has-data-checked:bg-primary/10',
          'has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col',
        ],
        // Figma `RadioButton`/`Checkbox` → `Type=Box` (identical in both sets).
        // Invalid only tints once selected; unselected keeps the neutral border.
        box: [
          'w-full cursor-pointer rounded-lg border border-input p-3 transition-colors *:data-[slot=field]:p-0',
          'has-data-checked:border-primary has-data-checked:bg-accent has-data-checked:text-accent-foreground',
          'has-aria-invalid:text-destructive has-aria-invalid:has-data-checked:border-destructive has-aria-invalid:has-data-checked:bg-destructive-muted',
          'has-data-disabled:cursor-not-allowed',
        ],
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

function FieldLabel({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<typeof Label> &
  VariantProps<typeof fieldLabelVariants>) {
  return (
    <Label
      data-slot="field-label"
      data-variant={variant}
      className={cn(fieldLabelVariants({ variant }), className)}
      {...props}
    />
  );
}

/**
 * The bold line at the top of a field. A `div` by default; pass
 * `render={<h4 />}` where the field is really a titled section a screen-reader
 * user should be able to navigate to by heading (a rubric criterion, say).
 */
function FieldTitle({
  className,
  render,
  ...props
}: useRender.ComponentProps<'div'>) {
  return useRender({
    defaultTagName: 'div',
    render,
    props: mergeProps<'div'>(
      {
        className: cn(
          // In a box, trim the half-leading ((24 - 16) / 2) off both edges so the
          // 12px inset measures to the cap height. Both edges, or a single-line
          // box stops centring against its control. (`text-box: trim-both`
          // once it's Baseline.)
          'flex w-fit items-center gap-1 text-base font-strong group-data-[disabled=true]/field:opacity-50 group-data-[variant=box]/field-label:-my-1',
          className,
        ),
      },
      props,
    ),
    state: { slot: 'field-label' },
  });
}

function FieldDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p
      data-slot="field-description"
      className={cn(
        // `text-start`, not `text-left`: it's here to defeat an inherited
        // `text-center`, and the physical value broke RTL.
        'text-start text-sm font-normal text-muted-foreground group-has-data-horizontal/field:text-balance [[data-variant=legend]+&]:-mt-1.5',
        'last:mt-0 nth-last-2:-mt-1',
        '[&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary',
        className,
      )}
      {...props}
    />
  );
}

function FieldSeparator({
  children,
  className,
  ...props
}: React.ComponentProps<'div'> & {
  children?: React.ReactNode;
}) {
  return (
    <div
      data-slot="field-separator"
      data-content={!!children}
      className={cn(
        'relative -my-2 h-5 text-sm group-data-[variant=outline]/field-group:-mb-2',
        className,
      )}
      {...props}
    >
      <Separator className="absolute inset-0 top-1/2" />
      {children && (
        <span
          className="relative mx-auto block w-fit bg-background px-2 text-muted-foreground"
          data-slot="field-separator-content"
        >
          {children}
        </span>
      )}
    </div>
  );
}

function FieldError({
  className,
  children,
  errors,
  ...props
}: React.ComponentProps<'div'> & {
  errors?: Array<{ message?: string } | undefined>;
}) {
  const content = useMemo(() => {
    if (children) {
      return children;
    }

    if (!errors?.length) {
      return null;
    }

    const uniqueErrors = [
      ...new Map(errors.map((error) => [error?.message, error])).values(),
    ];

    if (uniqueErrors?.length == 1) {
      return uniqueErrors[0]?.message;
    }

    return (
      <ul className="ms-4 flex list-disc flex-col gap-1">
        {uniqueErrors.map(
          (error, index) =>
            error?.message && <li key={index}>{error.message}</li>,
        )}
      </ul>
    );
  }, [children, errors]);

  if (!content) {
    return null;
  }

  return (
    <div
      role="alert"
      data-slot="field-error"
      className={cn('text-sm font-normal text-destructive', className)}
      {...props}
    >
      {content}
    </div>
  );
}

export {
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldContent,
  FieldTitle,
};
