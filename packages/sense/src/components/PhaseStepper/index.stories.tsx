import { Badge } from '@op/sense/Badge';
import { PhaseStepper } from '@op/sense/PhaseStepper';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { LuClock } from 'react-icons/lu';

const meta: Meta<typeof PhaseStepper> = {
  title: 'Composites/PhaseStepper',
  component: PhaseStepper,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof PhaseStepper>;

const phases = [
  {
    id: 'submissions',
    name: 'Submissions',
    startDate: '2026-06-01',
    endDate: '2026-06-14',
  },
  {
    id: 'review',
    name: 'Review',
    startDate: '2026-06-15',
    endDate: '2026-06-28',
  },
  { id: 'voting', name: 'Voting', startDate: '2026-07-01' },
  { id: 'results', name: 'Results' },
];

export const Default: Story = {
  render: () => <PhaseStepper phases={phases} currentPhaseId="review" />,
};

// The upcoming phase is interactive: hover shows the ripple + play button.
export const WithTransition: Story = {
  render: () => (
    <PhaseStepper
      phases={[
        ...phases.slice(0, 2),
        {
          ...phases[2]!,
          interactive: true,
          showOnHoverOnly: true,
          ariaLabel: 'Start Voting',
        },
        phases[3]!,
      ]}
      currentPhaseId="review"
      onTransition={() => {}}
    />
  ),
};

// A marker sits between steps: no number, and the steps after it keep theirs.
export const WithMarker: Story = {
  render: () => (
    <PhaseStepper
      phases={[
        ...phases.slice(0, 2),
        {
          id: 'develop',
          name: 'Build proposals',
          marker: {
            badge: (
              <Badge variant="accent">
                <LuClock data-icon="inline-start" aria-hidden />
                Coming soon
              </Badge>
            ),
            caption: 'Shortlisted ideas become proposals',
          },
        },
        ...phases.slice(2),
      ]}
      currentPhaseId="review"
    />
  ),
};

// A muted marker before the current step.
export const WithSkippedMarker: Story = {
  render: () => (
    <PhaseStepper
      phases={[
        ...phases.slice(0, 2),
        {
          id: 'develop',
          name: 'Build proposals',
          marker: {
            badge: <Badge variant="secondary">Skipped</Badge>,
            caption: 'Hidden from participants',
            isMuted: true,
          },
        },
        ...phases.slice(2),
      ]}
      currentPhaseId="voting"
    />
  ),
};
