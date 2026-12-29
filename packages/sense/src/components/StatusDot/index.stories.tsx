import {
  StatusDot,
  type StatusDotSwatch,
  getStatusDotColorClasses,
} from '@op/sense/StatusDot';
import { cn } from '@op/sense/lib/utils';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta: Meta<typeof StatusDot> = {
  title: 'Composites/StatusDot',
  component: StatusDot,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof StatusDot>;

export const Intents: Story = {
  render: () => (
    <div className="flex flex-col gap-3 text-base">
      <StatusDot intent="success">Approved</StatusDot>
      <StatusDot intent="danger">Rejected</StatusDot>
      <StatusDot intent="warning">Needs review</StatusDot>
      <StatusDot intent="neutral">Draft</StatusDot>
    </div>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      <StatusDot className="text-base">Small</StatusDot>
      <StatusDot size="md" className="gap-2 font-serif text-base">
        Medium
      </StatusDot>
    </div>
  ),
};

export const Primary: Story = {
  render: () => (
    <div className="flex flex-col gap-3 text-base">
      <StatusDot intent="primary">In progress</StatusDot>
    </div>
  ),
};

export const Hollow: Story = {
  render: () => (
    <div className="flex flex-col gap-3 text-base">
      <StatusDot intent="subtle" appearance="hollow">
        Not started
      </StatusDot>
      <StatusDot intent="neutral" appearance="hollow">
        Archived
      </StatusDot>
      <StatusDot intent="subtle" appearance="hollow" size="lg">
        Not started, large
      </StatusDot>
    </div>
  ),
};

const SWATCHES: StatusDotSwatch[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'gray',
];

export const Swatches: Story = {
  render: () => (
    <div className="flex flex-col gap-3 text-base">
      {SWATCHES.map((swatch) => (
        <StatusDot key={swatch} swatch={swatch} size="lg">
          {swatch}
        </StatusDot>
      ))}
    </div>
  ),
};

export const LargeSize: Story = {
  render: () => (
    <div className="flex flex-col gap-3 text-base">
      <StatusDot size="sm">Small, 8px</StatusDot>
      <StatusDot size="md">Medium, 12px</StatusDot>
      <StatusDot size="lg">Large, 14px</StatusDot>
    </div>
  ),
};

/** `getStatusDotColorClasses` paints another mark, such as a step of a track, in a dot's color. */
export const MatchingMarks: Story = {
  render: () => (
    <div className="flex flex-col gap-3 text-base">
      {SWATCHES.map((swatch) => {
        const { fill, border } = getStatusDotColorClasses({ swatch });

        return (
          <div key={swatch} className="flex items-center gap-3">
            <span
              aria-hidden
              className={cn(
                'flex size-5 items-center justify-center rounded-full border-2',
                border,
              )}
            >
              <span className={cn('size-2.5 rounded-full', fill)} />
            </span>
            <StatusDot swatch={swatch} size="lg">
              {swatch}
            </StatusDot>
          </div>
        );
      })}
    </div>
  ),
};
