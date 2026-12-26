import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@op/sense/Field';
import { Label } from '@op/sense/Label';
import { RadioGroup, RadioGroupItem } from '@op/sense/RadioGroup';
import { StatusDot, type StatusDotSwatch } from '@op/sense/StatusDot';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta: Meta<typeof RadioGroup> = {
  title: 'Primitives/RadioGroup',
  component: RadioGroup,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof RadioGroup>;

const plans = [
  ['starter', 'Starter Plan', 'Perfect for small businesses.'],
  ['pro', 'Pro Plan', 'Advanced features with more storage.'],
  ['enterprise', 'Enterprise Plan', 'For large teams.'],
];

export const Default: Story = {
  render: () => (
    <RadioGroup defaultValue="comfortable" className="max-w-sm">
      {[
        ['default', 'Default'],
        ['comfortable', 'Comfortable'],
        ['compact', 'Compact'],
      ].map(([value, label]) => (
        <div key={value} className="flex items-center gap-2">
          <RadioGroupItem value={value} id={`radio-${value}`} />
          <Label htmlFor={`radio-${value}`}>{label}</Label>
        </div>
      ))}
    </RadioGroup>
  ),
};

export const WithDescriptions: Story = {
  render: () => (
    <RadioGroup defaultValue="starter" className="max-w-sm gap-3">
      {plans.map(([value, title, description]) => (
        <Field key={value} orientation="horizontal">
          <RadioGroupItem
            value={value}
            id={`radio-plan-${value}`}
            aria-describedby={`radio-plan-${value}-description`}
          />
          <FieldContent>
            <FieldLabel htmlFor={`radio-plan-${value}`}>{title}</FieldLabel>
            <FieldDescription id={`radio-plan-${value}-description`}>
              {description}
            </FieldDescription>
          </FieldContent>
        </Field>
      ))}
    </RadioGroup>
  ),
};

export const Disabled: Story = {
  render: () => (
    <RadioGroup defaultValue="starter" disabled className="max-w-sm">
      {plans.map(([value, title]) => (
        <div key={value} className="flex items-center gap-2">
          <RadioGroupItem value={value} id={`radio-disabled-${value}`} />
          <Label htmlFor={`radio-disabled-${value}`}>{title}</Label>
        </div>
      ))}
    </RadioGroup>
  ),
};

export const Invalid: Story = {
  render: () => (
    <RadioGroup className="max-w-sm">
      {plans.map(([value, title]) => (
        <div key={value} className="flex items-center gap-2">
          <RadioGroupItem
            value={value}
            id={`radio-invalid-${value}`}
            aria-invalid="true"
          />
          <Label htmlFor={`radio-invalid-${value}`}>{title}</Label>
        </div>
      ))}
    </RadioGroup>
  ),
};

const swatches: StatusDotSwatch[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'gray',
];

/** An item shows its value through `children`: here a color swatch, ringed when it is picked. Each item is named by `aria-label`. */
export const Swatches: Story = {
  render: () => (
    <RadioGroup
      defaultValue="teal"
      aria-label="Color"
      className="flex flex-wrap gap-3"
    >
      {swatches.map((swatch) => (
        <RadioGroupItem
          key={swatch}
          value={swatch}
          aria-label={swatch}
          className="size-7 items-center justify-center border-0 bg-transparent data-checked:bg-transparent data-checked:outline-2 data-checked:outline-offset-1 data-checked:outline-foreground data-checked:outline-solid *:data-[slot=radio-group-indicator]:hidden"
        >
          <StatusDot swatch={swatch} size="lg">
            {null}
          </StatusDot>
        </RadioGroupItem>
      ))}
    </RadioGroup>
  ),
};
