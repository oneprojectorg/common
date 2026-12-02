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

// Initial dates pinned for stable snapshots; selection is stateful so both
// typing (the locale's short date, or YYYY-MM-DD) and calendar picks work.
const DefaultDemo = () => {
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
};

export const Default: Story = {
  render: () => <DefaultDemo />,
};

const BoundedDemo = () => {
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
};

export const WithBounds: Story = {
  render: () => <BoundedDemo />,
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

// Calendar-only picker (no typing), matching the upstream shadcn simple
// date-picker example.
const ButtonDemo = () => {
  const [date, setDate] = useState<Date | undefined>();

  return (
    <DatePickerButton
      label="Date"
      value={date}
      onChange={setDate}
      className="w-44"
    />
  );
};

export const ButtonVariant: Story = {
  render: () => <ButtonDemo />,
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

// French: the field reads and parses DD/MM/YYYY and the week starts Monday.
const FrenchDemo = () => {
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
};

export const French: Story = {
  render: () => <FrenchDemo />,
};

// The DirectionProvider stands in for the one the app layout mounts: arrow
// keys and the month chevrons flip. Typed digits may be Arabic-Indic or Latin.
const ArabicDemo = () => {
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
};

export const ArabicRTL: Story = {
  render: () => <ArabicDemo />,
};
