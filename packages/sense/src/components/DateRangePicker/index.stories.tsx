import { Button } from '@op/sense/Button';
import { Calendar } from '@op/sense/Calendar';
import { ar, hu, pt } from '@op/sense/CalendarLocales';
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
 * A start with no end: the trigger asks for the end, and the next click
 * finishes the range, before or after the start. The error is what the phase
 * editor shows when Save is pressed before the end is picked.
 */
export const MissingEndDay: Story = {
  render: function MissingEndDay() {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 11, 18),
    });

    return (
      <DateRangePicker
        label="Start and end dates"
        errorMessage={range?.from && !range.to ? 'Add an end date' : undefined}
        value={range}
        onChange={setRange}
        className="w-72"
      />
    );
  },
};

/**
 * A saved start that `minDate` now excludes, as when an earlier phase was
 * extended. Opening shows nothing selected, starts on `defaultMonth`, and the
 * next click is a new start.
 */
export const SavedStartOutsideBounds: Story = {
  render: function SavedStartOutsideBounds() {
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 2, 2),
    });

    return (
      <DateRangePicker
        label="Start and end dates"
        value={range}
        onChange={setRange}
        minDate={new Date(2026, 3, 6)}
        defaultMonth={new Date(2026, 3, 6)}
        className="w-72"
      />
    );
  },
};

/**
 * The trigger states a shared month or year once, in each locale's own order,
 * with an arrow in place of the dash.
 */
export const RangeText: Story = {
  render: function RangeText() {
    const rows: { label: string; value: DateRange }[] = [
      {
        label: 'Within a month',
        value: { from: new Date(2026, 0, 12), to: new Date(2026, 0, 20) },
      },
      {
        label: 'Within a year',
        value: { from: new Date(2026, 0, 12), to: new Date(2026, 1, 8) },
      },
      {
        label: 'Across years',
        value: { from: new Date(2026, 11, 28), to: new Date(2027, 0, 4) },
      },
      {
        label: 'One day',
        value: { from: new Date(2026, 0, 12), to: new Date(2026, 0, 12) },
      },
    ];
    const localized = rows[1]?.value;

    return (
      <div className="flex w-80 flex-col gap-4">
        {rows.map((row) => (
          <DateRangePicker
            key={row.label}
            label={row.label}
            value={row.value}
          />
        ))}
        <DateRangePicker label="Magyar" locale={hu} value={localized} />
        <DateRangePicker label="Português" locale={pt} value={localized} />
        <DirectionProvider direction="rtl">
          <div dir="rtl">
            <DateRangePicker
              label="العربية"
              locale={ar}
              numerals="arab"
              value={localized}
            />
          </div>
        </DirectionProvider>
      </div>
    );
  },
};

/** A long range in a narrow column wraps onto a second line instead of being cut off. */
export const LongRangeWraps: Story = {
  args: {
    label: 'Datas de início e fim',
    locale: pt,
    value: { from: new Date(2026, 11, 28), to: new Date(2027, 0, 4) },
    className: 'w-56',
  },
};

/** `open` with `onOpenChange`: something else on the page can open the calendar. */
export const ControlledOpen: Story = {
  render: function ControlledOpen() {
    const [range, setRange] = useState<DateRange | undefined>();
    const [open, setOpen] = useState(false);

    return (
      <div className="flex w-72 flex-col gap-4">
        <Button variant="outline" onClick={() => setOpen(true)}>
          Add dates
        </Button>
        <DateRangePicker
          label="Phase dates"
          value={range}
          onChange={setRange}
          open={open}
          onOpenChange={setOpen}
        />
      </div>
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
    errorMessage: 'This phase overlaps the one before it.',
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
