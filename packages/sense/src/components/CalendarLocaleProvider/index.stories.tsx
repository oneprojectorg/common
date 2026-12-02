import { Calendar } from '@op/sense/Calendar';
import { CalendarLocaleProvider } from '@op/sense/CalendarLocaleProvider';
import { ar, fr } from '@op/sense/CalendarLocales';
import { DatePicker, DatePickerButton } from '@op/sense/DatePicker';
import { DateRangePicker } from '@op/sense/DateRangePicker';
import type { DateRange } from '@op/sense/DateRangePicker';
import { DirectionProvider } from '@op/sense/Direction';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

const meta: Meta<typeof CalendarLocaleProvider> = {
  title: 'Composites/CalendarLocaleProvider',
  component: CalendarLocaleProvider,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof CalendarLocaleProvider>;

/** French from the provider: no picker below it passes `locale`. */
export const French: Story = {
  render: function French() {
    const [date, setDate] = useState<Date | undefined>(new Date(2026, 5, 15));
    const [range, setRange] = useState<DateRange | undefined>({
      from: new Date(2026, 5, 15),
      to: new Date(2026, 6, 3),
    });

    return (
      <CalendarLocaleProvider locale={fr}>
        <div className="flex w-72 flex-col gap-6">
          <DatePicker label="Date de début" value={date} onChange={setDate} />
          <DateRangePicker
            label="Dates de la phase"
            value={range}
            onChange={setRange}
          />
        </div>
      </CalendarLocaleProvider>
    );
  },
};

/**
 * Arabic with Arabic-Indic digits, mounted beside `DirectionProvider` the way
 * the app's locale layout mounts both. A plain `Calendar` follows it too.
 */
export const ArabicRTL: Story = {
  render: function ArabicRTL() {
    const [date, setDate] = useState<Date | undefined>(new Date(2026, 5, 15));

    return (
      <DirectionProvider direction="rtl">
        <CalendarLocaleProvider locale={ar} numerals="arab">
          <div dir="rtl" className="flex flex-col gap-6">
            <DatePickerButton
              label="تاريخ البدء"
              value={date}
              onChange={setDate}
              className="w-72"
            />
            <Calendar
              mode="single"
              selected={date}
              onSelect={setDate}
              defaultMonth={new Date(2026, 5, 1)}
              className="w-fit rounded border"
            />
          </div>
        </CalendarLocaleProvider>
      </DirectionProvider>
    );
  },
};
