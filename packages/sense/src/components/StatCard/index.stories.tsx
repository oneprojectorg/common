import { Skeleton } from '@op/sense/Skeleton';
import { StatCard, StatCardDetail, StatCardGroup } from '@op/sense/StatCard';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta: Meta<typeof StatCard> = {
  title: 'Composites/StatCard',
  component: StatCard,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof StatCard>;

export const Default: Story = {
  args: { label: 'Proposals selected', children: '12', className: 'max-w-60' },
};

export const WithDetail: Story = {
  args: {
    label: 'Participants voted',
    children: (
      <>
        148 <StatCardDetail>of 320</StatCardDetail>
      </>
    ),
    className: 'max-w-60',
  },
};

/** A live region, so a figure that changes is announced. */
export const Group: Story = {
  render: () => (
    <StatCardGroup aria-live="polite">
      <StatCard label="Participants voted">
        148 <StatCardDetail>of 320</StatCardDetail>
      </StatCard>
      <StatCard label="Proposals selected">12</StatCard>
      <StatCard label="Total allocated">
        $84,000 <StatCardDetail>of $100,000</StatCardDetail>
      </StatCard>
    </StatCardGroup>
  ),
};

/** Two cards keep the width they have in a group of three, centred. */
export const GroupOfTwo: Story = {
  render: () => (
    <StatCardGroup>
      <StatCard label="Participants voted">
        148 <StatCardDetail>of 320</StatCardDetail>
      </StatCard>
      <StatCard label="Proposals selected">12</StatCard>
    </StatCardGroup>
  ),
};

export const Loading: Story = {
  render: () => (
    <StatCardGroup>
      <StatCard label={<Skeleton className="h-4 w-24" />}>
        <Skeleton className="h-8 w-16" />
      </StatCard>
      <StatCard label={<Skeleton className="h-4 w-24" />}>
        <Skeleton className="h-8 w-16" />
      </StatCard>
    </StatCardGroup>
  ),
};
