import { Badge } from '@op/sense/Badge';
import { PhaseCard, ReadOnlyPhaseCard } from '@op/sense/PhaseCard';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { LuClock } from 'react-icons/lu';

const meta: Meta<typeof PhaseCard> = {
  title: 'Composites/PhaseCard',
  component: PhaseCard,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof PhaseCard>;

const Row = ({ children }: { children: ReactNode }) => (
  <ol className="w-96">
    <li>{children}</li>
  </ol>
);

// The states composed into the decision Overview timeline — the default view.
export const Timeline: Story = {
  render: () => (
    <ol className="flex w-96 flex-col gap-2">
      <li>
        <PhaseCard
          state="completed"
          name="Submissions"
          startDate="2026-06-01"
          endDate="2026-06-14"
        />
      </li>
      <li>
        <PhaseCard
          state="current"
          name="Review"
          startDate="2026-06-15"
          endDate="2026-06-28"
          isNowOpen
          href="#"
        />
      </li>
      <li>
        <PhaseCard
          state="upcoming"
          name="Voting"
          startDate="2026-07-01"
          endDate="2026-07-14"
          isAdvanceable
          onAdvance={() => {}}
        />
      </li>
      <li>
        <PhaseCard state="upcoming" name="Results" />
      </li>
    </ol>
  ),
};

// Completed: gray rail, name with a green check, dates below.
// Names wrap inside the card; a name with no separator breaks rather than overflowing.
export const LongNames: Story = {
  render: () => (
    <ol className="flex w-96 flex-col gap-2">
      <li>
        <PhaseCard
          state="completed"
          name="Community submissions and eligibility screening"
          startDate="2026-06-01"
          endDate="2026-06-14"
        />
      </li>
      <li>
        <PhaseCard
          state="current"
          name="Participatory review of shortlisted proposals"
          startDate="2026-06-15"
          endDate="2026-06-28"
          isNowOpen
          href="#"
        />
      </li>
      <li>
        <PhaseCard
          state="upcoming"
          name="Evenifitissomethingridiculouslikethiswithnoseparator"
          startDate="2026-07-01"
          endDate="2026-07-14"
          isAdvanceable
          onAdvance={() => {}}
        />
      </li>
      <li>
        <PhaseCard
          state="upcoming"
          name="Final results and announcement of funded projects"
          editLink={<a href="#" />}
          startDate="2026-07-15"
          endDate="2026-07-30"
        />
      </li>
    </ol>
  ),
};

export const Completed: Story = {
  render: () => (
    <Row>
      <PhaseCard
        state="completed"
        name="Submissions"
        startDate="2026-06-01"
        endDate="2026-06-14"
      />
    </Row>
  ),
};

// Current: filled teal card linking out; the arrow reveals on hover/focus.
export const Current: Story = {
  render: () => (
    <Row>
      <PhaseCard
        state="current"
        name="Review"
        startDate="2026-06-15"
        endDate="2026-06-28"
        isNowOpen
        href="#"
      />
    </Row>
  ),
};

// Saved as whole UTC days; `timeZone` shows them in another zone, here a day later at the end.
export const InTimeZone: Story = {
  render: () => (
    <Row>
      <PhaseCard
        state="current"
        name="Review"
        startDate="2026-12-09T00:00:00.000Z"
        endDate="2026-12-20T23:59:59.999Z"
        timeZone="Asia/Tokyo"
        href="#"
      />
    </Row>
  ),
};

// Upcoming: gray rail, name over dates.
export const Upcoming: Story = {
  render: () => (
    <Row>
      <PhaseCard
        state="upcoming"
        name="Voting"
        startDate="2026-07-01"
        endDate="2026-07-14"
      />
    </Row>
  ),
};

// Advanceable: light card with a Start button.
export const Advanceable: Story = {
  render: () => (
    <Row>
      <PhaseCard
        state="upcoming"
        name="Voting"
        startDate="2026-07-01"
        isAdvanceable
        onAdvance={() => {}}
      />
    </Row>
  ),
};

export const Editing: Story = {
  render: () => (
    <ol className="flex w-96 flex-col gap-2">
      <li>
        <PhaseCard
          state="completed"
          name="Submissions"
          startDate="2026-06-01"
          endDate="2026-06-14"
          editLink={<a href="#" />}
        />
      </li>
      <li>
        <PhaseCard
          state="current"
          name="Review"
          startDate="2026-06-15"
          endDate="2026-06-28"
          isNowOpen
          editLink={<a href="#" />}
        />
      </li>
      <li>
        <PhaseCard
          state="upcoming"
          name="Voting"
          needsSetup
          isLead
          blurb="Members vote on the shortlisted proposals."
          editLink={<a href="#" />}
        />
      </li>
      <li>
        <PhaseCard
          state="upcoming"
          name="Results"
          needsSetup
          blurb="Share the outcome with everyone."
          editLink={<a href="#" />}
        />
      </li>
    </ol>
  ),
};

export const Setup: Story = {
  render: () => (
    <Row>
      <PhaseCard
        state="upcoming"
        name="Voting"
        needsSetup
        isLead
        blurb="Members vote on the shortlisted proposals."
        editLink={<a href="#" />}
      />
    </Row>
  ),
};

const comingSoonBadge = (
  <Badge variant="accent">
    <LuClock data-icon="inline-start" aria-hidden />
    Coming soon
  </Badge>
);

// Upcoming with a badge above the name and a caption in place of the dates.
export const UpcomingWithBadge: Story = {
  render: () => (
    <Row>
      <PhaseCard
        state="upcoming"
        name="Build proposals"
        badge={comingSoonBadge}
        caption="Shortlisted ideas become proposals"
      />
    </Row>
  ),
};

// Skipped: muted name with its badge beside it, a caption below.
export const Skipped: Story = {
  render: () => (
    <Row>
      <PhaseCard
        state="skipped"
        name="Build proposals"
        badge={<Badge variant="secondary">Skipped</Badge>}
        caption="Hidden from participants"
      />
    </Row>
  ),
};

// Read-only: the editing treatment for a phase with no editor.
export const ReadOnly: Story = {
  render: () => (
    <Row>
      <ReadOnlyPhaseCard
        name="Build proposals"
        badge={comingSoonBadge}
        caption="Shortlisted ideas become proposals"
      />
    </Row>
  ),
};
