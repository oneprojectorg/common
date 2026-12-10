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

/** Days before `minDate` can't be picked. */
export const Range: Story = {
  render: function Range() {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 0, 12),
      to: new Date(2026, 1, 8),
    });

    return (
      <DateRangePicker
        label="Phase dates"
        description="Pick the first and the last day of the phase."
        value={range}
        onChange={setRange}
        minDate={new Date(2026, 0, 5)}
        className="w-72"
      />
    );
  },
};

/** With no range yet, the calendar opens on `defaultMonth`. */
export const EmptyWithDefaultMonth: Story = {
  render: function EmptyWithDefaultMonth() {
    const [range, setRange] = useState<DateRange | undefined>();

    return (
      <DateRangePicker
        label="Results phase"
        description="Starts the day after voting ends."
        value={range}
        onChange={setRange}
        minDate={new Date(2026, 2, 9)}
        defaultMonth={new Date(2026, 2, 9)}
        className="w-72"
      />
    );
  },
};

/**
 * Closing after one click keeps the start: the trigger asks for the end, and
 * reopening makes the next click the end. The line under the calendar guides
 * each step.
 */
export const HalfPicked: Story = {
  render: function HalfPicked() {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 11, 18),
    });

    return (
      <DateRangePicker
        label="Start and end dates"
        placeholder="Pick a start and end date"
        endPlaceholder="pick an end date"
        startPrompt="Pick a start date"
        endPrompt="Now pick an end date"
        errorMessage={range?.from && !range.to ? 'Add an end date' : undefined}
        value={range}
        onChange={setRange}
        className="w-72"
      />
    );
  },
};

/** `selection="live"`: every click reports the range so far, and the popover stays open. */
export const LiveSelection: Story = {
  render: function LiveSelection() {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 0, 12),
      to: new Date(2026, 1, 8),
    });

    return (
      <DateRangePicker
        label="Phase dates"
        selection="live"
        value={range}
        onChange={setRange}
        className="w-72"
      />
    );
  },
};

/**
 * Arabic, right to left, with Arabic-Indic digits. The `DirectionProvider`
 * stands in for the one the app layout mounts: the picker reads `dir` from it,
 * so the arrow keys and the month chevrons flip.
 */
export const ArabicRTL: Story = {
  render: function ArabicRTL() {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 0, 12),
      to: new Date(2026, 1, 8),
    });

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
            className="w-72"
          />
        </div>
      </DirectionProvider>
    );
  },
};

export const Disabled: Story = {
  args: {
    label: 'Phase dates',
    disabled: true,
    value: { from: new Date(2026, 0, 12), to: new Date(2026, 1, 8) },
    className: 'w-72',
  },
};

/** A read-only text field: focusable and announced, with no calendar. */
export const ReadOnly: Story = {
  args: {
    label: 'Phase dates',
    description: 'A past phase keeps its dates.',
    readOnly: true,
    value: { from: new Date(2026, 0, 12), to: new Date(2026, 1, 8) },
    className: 'w-72',
  },
};

export const WithError: Story = {
  args: {
    label: 'Phase dates',
    required: true,
    errorMessage: 'The phase must end after it starts.',
    value: { from: new Date(2026, 0, 12), to: new Date(2026, 1, 8) },
    className: 'w-72',
  },
};

/**
 * No older range composite exists, so this sets the raw shadcn Popover +
 * Calendar composition beside the composite. The raw one has no label, no
 * locale, and trigger text in the browser's format.
 */
export const ComparedWithRawComposition: Story = {
  render: function ComparedWithRawComposition() {
    const [raw, setRaw] = useState<DateRange | undefined>({
      from: new Date(2026, 0, 12),
      to: new Date(2026, 1, 8),
    });
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 0, 12),
      to: new Date(2026, 1, 8),
    });

    return (
      <div className="flex w-72 flex-col gap-8">
        <section className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            Raw Popover + Calendar
          </p>
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  className="justify-start font-normal"
                />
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
            value={range}
            onChange={setRange}
          />
        </section>
      </div>
    );
  },
};
