import { Button } from '@op/sense/Button';
import { Calendar } from '@op/sense/Calendar';
import { ar } from '@op/sense/CalendarLocales';
import { DateRangePicker } from '@op/sense/DateRangePicker';
import type { DateRange } from '@op/sense/DateRangePicker';
import { DirectionProvider } from '@op/sense/Direction';
import { Popover, PopoverContent, PopoverTrigger } from '@op/sense/Popover';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { LuCalendar } from 'react-icons/lu';

const meta: Meta<typeof DateRangePicker> = {
  title: 'Composites/DateRangePicker',
  component: DateRangePicker,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof DateRangePicker>;

const pinnedRange: DateRange = {
  from: new Date(2026, 0, 12),
  to: new Date(2026, 1, 8),
};

const RangeDemo = () => {
  const [range, setRange] = useState<DateRange | undefined>(pinnedRange);

  return (
    <DateRangePicker
      label="Phase dates"
      description="Pick the first and the last day of the phase."
      value={range}
      onChange={setRange}
      minDate={new Date(2026, 0, 5)}
    />
  );
};

export const Range: Story = {
  render: () => <RangeDemo />,
};

// The DirectionProvider stands in for the one the app layout mounts: the
// picker reads `dir` from it, so arrow keys and the month chevrons flip.
const ArabicDemo = () => {
  const [range, setRange] = useState<DateRange | undefined>(pinnedRange);

  return (
    <DirectionProvider direction="rtl">
      <div dir="rtl">
        <DateRangePicker
          label="تواريخ المرحلة"
          placeholder="اختر الفترة"
          locale={ar}
          numerals="arab"
          value={range}
          onChange={setRange}
        />
      </div>
    </DirectionProvider>
  );
};

export const ArabicRTL: Story = {
  render: () => <ArabicDemo />,
};

export const Disabled: Story = {
  args: { label: 'Phase dates', disabled: true, value: pinnedRange },
};

export const ReadOnly: Story = {
  args: {
    label: 'Phase dates',
    description: 'A past phase keeps its dates.',
    readOnly: true,
    value: pinnedRange,
  },
};

export const WithError: Story = {
  args: {
    label: 'Phase dates',
    required: true,
    errorMessage: 'The phase must end after it starts.',
    value: pinnedRange,
  },
};

// No older range composite exists, so this sets the composite beside the raw
// shadcn Popover + Calendar composition it replaces. The raw one has no
// label, no locale and English-only trigger text.
const ComparisonDemo = () => {
  const [raw, setRaw] = useState<DateRange | undefined>(pinnedRange);
  const [composite, setComposite] = useState<DateRange | undefined>(
    pinnedRange,
  );

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">Raw Popover + Calendar</p>
        <Popover>
          <PopoverTrigger
            render={
              <Button variant="outline" className="justify-start font-normal" />
            }
          >
            <LuCalendar />
            {raw?.from && raw.to
              ? `${raw.from.toLocaleDateString()} – ${raw.to.toLocaleDateString()}`
              : 'Pick a date range'}
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              mode="range"
              numberOfMonths={2}
              selected={raw}
              defaultMonth={raw?.from}
              onSelect={setRaw}
            />
          </PopoverContent>
        </Popover>
      </section>
      <section className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">DateRangePicker</p>
        <DateRangePicker
          label="Phase dates"
          value={composite}
          onChange={setComposite}
        />
      </section>
    </div>
  );
};

export const ComparedWithRawComposition: Story = {
  render: () => <ComparisonDemo />,
};
