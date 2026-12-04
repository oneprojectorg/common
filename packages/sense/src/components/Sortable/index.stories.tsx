import { DragHandle, Sortable } from '@op/sense/Sortable';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

const meta: Meta<typeof Sortable> = {
  title: 'Composites/Sortable',
  component: Sortable,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof Sortable>;

const initialPhases = [
  { id: 'submissions', name: 'Submissions' },
  { id: 'review', name: 'Review' },
  { id: 'voting', name: 'Voting' },
  { id: 'results', name: 'Results' },
];

// Drag the handle to reorder. Keyboard: tab to a handle, space to lift,
// arrows to move, space to drop.
const WithHandleDemo = () => {
  const [phases, setPhases] = useState(initialPhases);

  return (
    <Sortable
      items={phases}
      onChange={setPhases}
      dragTrigger="handle"
      aria-label="Process phases"
      className="w-80 gap-2"
      getItemLabel={(phase) => phase.name}
    >
      {(phase, controls) => (
        <div className="flex items-center gap-2 rounded-lg border bg-background p-3">
          <DragHandle {...controls.dragHandleProps} />
          <span className="text-base">{phase.name}</span>
        </div>
      )}
    </Sortable>
  );
};

export const WithHandle: Story = {
  render: () => <WithHandleDemo />,
};

// `disabled` blocks every drag, say while a save runs; handles stay focusable.
export const Disabled: Story = {
  render: () => (
    <Sortable
      items={initialPhases}
      onChange={() => {}}
      disabled
      aria-label="Process phases"
      className="w-80 gap-2"
      getItemLabel={(phase) => phase.name}
    >
      {(phase, controls) => (
        <div className="flex items-center gap-2 rounded-lg border bg-background p-3">
          <DragHandle {...controls.dragHandleProps} />
          <span className="text-base">{phase.name}</span>
        </div>
      )}
    </Sortable>
  ),
};

// The whole row is draggable when dragTrigger="item".
const WholeItemDemo = () => {
  const [phases, setPhases] = useState(initialPhases);

  return (
    <Sortable
      items={phases}
      onChange={setPhases}
      dragTrigger="item"
      aria-label="Process phases"
      className="w-80 gap-2"
      getItemLabel={(phase) => phase.name}
    >
      {(phase) => (
        <div className="rounded-lg border bg-background p-3 text-base">
          {phase.name}
        </div>
      )}
    </Sortable>
  );
};

export const WholeItemDrag: Story = {
  render: () => <WholeItemDemo />,
};

// `accessibility` replaces dnd-kit's English, id-reading announcements; pass
// translated copy. `onChange` also hands over the item that was moved.
const AnnouncementsDemo = () => {
  const [phases, setPhases] = useState(initialPhases);
  const [lastMoved, setLastMoved] = useState<string | null>(null);
  const nameOf = (id: string | number) =>
    phases.find((phase) => phase.id === id)?.name ?? String(id);
  const positionOf = (id: string | number) =>
    phases.findIndex((phase) => phase.id === id) + 1;

  return (
    <div className="flex w-80 flex-col gap-4">
      <Sortable
        items={phases}
        onChange={(next, moved) => {
          setPhases(next);
          setLastMoved(moved.name);
        }}
        aria-label="Process phases"
        className="gap-2"
        getItemLabel={(phase) => phase.name}
        accessibility={{
          screenReaderInstructions: {
            draggable:
              'To pick up a phase, press Space. Use the arrow keys to move it, then Space to drop it or Escape to cancel.',
          },
          announcements: {
            onDragStart: ({ active }) =>
              `Picked up ${nameOf(active.id)}, position ${positionOf(active.id)} of ${phases.length}.`,
            onDragOver: ({ active, over }) =>
              over
                ? `${nameOf(active.id)} moved to position ${positionOf(over.id)} of ${phases.length}.`
                : undefined,
            onDragEnd: ({ active, over }) =>
              over
                ? `${nameOf(active.id)} dropped at position ${positionOf(over.id)}.`
                : `${nameOf(active.id)} returned to its place.`,
            onDragCancel: ({ active }) =>
              `Move cancelled. ${nameOf(active.id)} stays where it was.`,
          },
        }}
      >
        {(phase, controls) => (
          <div className="flex items-center gap-2 rounded-lg border bg-background p-3">
            <DragHandle
              {...controls.dragHandleProps}
              aria-label={`Move ${phase.name}`}
            />
            <span className="text-base">{phase.name}</span>
          </div>
        )}
      </Sortable>
      <p aria-live="polite" className="text-label text-muted-foreground">
        {lastMoved ? `Last moved: ${lastMoved}` : 'Nothing moved yet'}
      </p>
    </div>
  );
};

export const TranslatedAnnouncements: Story = {
  render: () => <AnnouncementsDemo />,
};

// Rows are both the drag target and the scroll surface here. Check with device
// emulation — a mouse wheel scrolls regardless of the rows' `touch-action`.
const WholeItemDragInScrollingListDemo = () => {
  const [phases, setPhases] = useState(
    Array.from({ length: 12 }, (_, index) => ({
      id: `phase-${index}`,
      name: `Phase ${index + 1}`,
    })),
  );

  return (
    <div className="h-64 w-80 overflow-y-auto rounded-lg border p-2">
      <Sortable
        items={phases}
        onChange={setPhases}
        dragTrigger="item"
        aria-label="Process phases"
        className="gap-2"
        getItemLabel={(phase) => phase.name}
      >
        {(phase) => (
          <div className="rounded-lg border bg-background p-3 text-base">
            {phase.name}
          </div>
        )}
      </Sortable>
    </div>
  );
};

export const WholeItemDragInScrollingList: Story = {
  render: () => <WholeItemDragInScrollingListDemo />,
};
