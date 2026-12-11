import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from '@op/sense/Field';
import { Label } from '@op/sense/Label';
import { Switch } from '@op/sense/Switch';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta: Meta<typeof Switch> = {
  title: 'Primitives/Switch',
  component: Switch,
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'select',
      options: ['default', 'sm'],
    },
  },
};

export default meta;

type Story = StoryObj<typeof Switch>;

export const Default: Story = {};

export const WithLabel: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Switch id="switch-airplane" />
      <Label htmlFor="switch-airplane">Airplane mode</Label>
    </div>
  ),
};

export const Checked: Story = {
  args: {
    defaultChecked: true,
  },
};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Switch size="sm" defaultChecked />
      <Switch size="default" defaultChecked />
    </div>
  ),
};

export const WithDescription: Story = {
  render: () => (
    <Field orientation="horizontal" className="max-w-sm gap-4">
      <FieldContent>
        <FieldLabel htmlFor="switch-notifications">Notifications</FieldLabel>
        <FieldDescription id="switch-notifications-description">
          Receive emails about new decisions and comments.
        </FieldDescription>
      </FieldContent>
      <Switch
        id="switch-notifications"
        aria-describedby="switch-notifications-description"
        defaultChecked
      />
    </Field>
  ),
};

export const Disabled: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Switch disabled />
      <Switch disabled defaultChecked />
    </div>
  ),
};

export const ReadOnly: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <Switch readOnly aria-label="Off" />
      <Switch readOnly defaultChecked aria-label="On" />
    </div>
  ),
};
