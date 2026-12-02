import { ar, fr } from '@op/sense/CalendarLocales';
import { DatePicker, DatePickerButton } from '@op/sense/DatePicker';
import { DirectionProvider } from '@op/sense/Direction';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

const meta: Meta<typeof DatePicker> = {
  title: 'Composites/DatePicker',
  component: DatePicker,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof DatePicker>;

/** Type the date (MM/DD/YYYY in English, or YYYY-MM-DD) or pick it from the calendar. */
export const Default: Story = {
  render: function Default() {
    const [date, setDate] = useState<Date | undefined>(new Date(2026, 5, 15));

    return (
      <DatePicker
        label="Start date"
        description="Type a date or pick one from the calendar."
        value={date}
        onChange={setDate}
        className="w-72"
      />
    );
  },
};

/** Days outside `minDate` and `maxDate` can't be picked. */
export const WithBounds: Story = {
  render: function WithBounds() {
    const [date, setDate] = useState<Date | undefined>(new Date(2026, 5, 15));

    return (
      <DatePicker
        label="End date"
        required
        value={date}
        onChange={setDate}
        minDate={new Date(2026, 5, 10)}
        maxDate={new Date(2026, 6, 10)}
        className="w-72"
      />
    );
  },
};

export const States: Story = {
  render: () => (
    <div className="flex w-72 flex-col gap-6">
      <DatePicker label="Disabled" disabled value={new Date(2026, 5, 15)} />
      <DatePicker
        label="Read-only with description"
        description="The start date can't change once the phase has begun."
        readOnly
        value={new Date(2026, 5, 15)}
      />
      <DatePicker
        label="With error"
        errorMessage="The end date must come after the start date."
        value={new Date(2026, 5, 15)}
      />
    </div>
  ),
};

/** Calendar only, no typing: the upstream shadcn simple date-picker example. */
export const ButtonVariant: Story = {
  render: function ButtonVariant() {
    const [date, setDate] = useState<Date | undefined>();

    return (
      <DatePickerButton
        label="Date"
        value={date}
        onChange={setDate}
        className="w-44"
      />
    );
  },
};

export const ButtonReadOnly: Story = {
  render: () => (
    <DatePickerButton
      label="Date"
      readOnly
      value={new Date(2026, 5, 15)}
      className="w-44"
    />
  ),
};

/** French: the field shows and reads DD/MM/YYYY, and the week starts on Monday. */
export const French: Story = {
  render: function French() {
    const [date, setDate] = useState<Date | undefined>(new Date(2026, 5, 15));

    return (
      <DatePicker
        label="Date de début"
        locale={fr}
        value={date}
        onChange={setDate}
        className="w-72"
      />
    );
  },
};

/**
 * Arabic, right to left. The `DirectionProvider` stands in for the one the app
 * layout mounts, so the arrow keys and the month chevrons flip. The field
 * reads Arabic-Indic or Latin digits.
 */
export const ArabicRTL: Story = {
  render: function ArabicRTL() {
    const [date, setDate] = useState<Date | undefined>(new Date(2026, 5, 15));

    return (
      <DirectionProvider direction="rtl">
        <div dir="rtl" className="flex w-72 flex-col gap-6">
          <DatePicker
            label="تاريخ البدء"
            locale={ar}
            value={date}
            onChange={setDate}
          />
          <DatePickerButton
            label="تاريخ الانتهاء"
            locale={ar}
            numerals="arab"
            value={date}
            onChange={setDate}
          />
        </div>
      </DirectionProvider>
    );
  },
};
