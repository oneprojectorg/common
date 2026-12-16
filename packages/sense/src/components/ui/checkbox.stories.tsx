import { Checkbox } from '@op/sense/Checkbox';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@op/sense/Field';
import { Label } from '@op/sense/Label';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta: Meta<typeof Checkbox> = {
  title: 'Primitives/Checkbox',
  component: Checkbox,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof Checkbox>;

export const Default: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Checkbox id="checkbox-terms" />
      <Label htmlFor="checkbox-terms">Accept terms and conditions</Label>
    </div>
  ),
};

export const Checked: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Checkbox id="checkbox-checked" defaultChecked />
      <Label htmlFor="checkbox-checked">Email me about product updates</Label>
    </div>
  ),
};

export const WithDescription: Story = {
  render: () => (
    <Field orientation="horizontal" className="max-w-sm">
      <Checkbox
        id="checkbox-notifications"
        aria-describedby="checkbox-notifications-description"
        defaultChecked
      />
      <FieldContent>
        <FieldLabel htmlFor="checkbox-notifications">
          Enable notifications
        </FieldLabel>
        <FieldDescription id="checkbox-notifications-description">
          You can enable or disable notifications at any time.
        </FieldDescription>
      </FieldContent>
    </Field>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Checkbox id="checkbox-disabled" disabled />
        <Label htmlFor="checkbox-disabled">Accept terms and conditions</Label>
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="checkbox-disabled-checked" disabled defaultChecked />
        <Label htmlFor="checkbox-disabled-checked">
          Email me about product updates
        </Label>
      </div>
    </div>
  ),
};

export const Indeterminate: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Checkbox id="checkbox-indeterminate" indeterminate />
      <Label htmlFor="checkbox-indeterminate">Select all shown</Label>
    </div>
  ),
};

export const Invalid: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Checkbox id="checkbox-invalid" aria-invalid="true" />
      <Label htmlFor="checkbox-invalid">Accept terms and conditions</Label>
    </div>
  ),
};
