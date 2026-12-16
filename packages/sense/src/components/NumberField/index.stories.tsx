import { FieldDescription, FieldLabel } from '@op/sense/Field';
import { NumberField } from '@op/sense/NumberField';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

const meta: Meta<typeof NumberField> = {
  title: 'Composites/NumberField',
  component: NumberField,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof NumberField>;

const DefaultDemo = () => {
  const [amount, setAmount] = useState<number | null>(250);

  return (
    <NumberField
      label="Budget"
      description="Whole numbers or decimals; non-numeric input is filtered."
      prefixText="$"
      value={amount}
      onChange={setAmount}
      className="w-72"
    />
  );
};

export const Default: Story = {
  render: () => <DefaultDemo />,
};

const NarrowInputDemo = () => {
  const [amount, setAmount] = useState<number | null>(null);

  return (
    <NumberField
      label="Budget"
      description="Long helper text wraps at the field's edge, not at the input's."
      prefixText="$"
      value={amount}
      onChange={setAmount}
      className="w-96"
      inputGroupClassName="w-48"
    />
  );
};

export const NarrowInput: Story = {
  render: () => <NarrowInputDemo />,
};

const BoundsDemo = () => {
  const [votes, setVotes] = useState<number | null>(5);

  return (
    <NumberField
      label="Votes"
      description="Between 0 and 10. Bounds are validated on blur."
      minValue={0}
      maxValue={10}
      value={votes}
      onChange={setVotes}
      className="w-72"
    />
  );
};

export const WithBounds: Story = {
  render: () => <BoundsDemo />,
};

// Type Arabic-Indic (٠١٢٣) or Persian (۰۱۲۳) digits — they normalize to
// ASCII on input, and the field stays LTR in RTL locales.
const ArabicDigitsDemo = () => {
  const [amount, setAmount] = useState<number | null>(null);

  return (
    <div dir="rtl">
      <NumberField
        label="المبلغ"
        description="جرّب كتابة ٤٢ أو ۴۲"
        value={amount}
        onChange={setAmount}
        className="w-72"
      />
    </div>
  );
};

export const ArabicDigits: Story = {
  render: () => <ArabicDigitsDemo />,
};

export const States: Story = {
  render: () => (
    <div className="flex w-72 flex-col gap-6">
      <NumberField label="Disabled" disabled value={42} />
      <NumberField label="Read-only" readOnly value={42} />
      <NumberField
        label="With error"
        errorMessage="The budget exceeds the remaining funds."
        value={9000}
      />
    </div>
  ),
};

// The input's aria-describedby lists the caller's id first, then the field's
// own description and error, so a screen reader reads all three on focus.
const LinkedDescriptionDemo = () => {
  const [count, setCount] = useState<number | null>(-3);

  return (
    <div className="flex w-112 items-start justify-between gap-6">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <FieldLabel htmlFor="linked-count">
          Expected number of participants
        </FieldLabel>
        <FieldDescription id="linked-count-hint">
          Anyone taking part: submitting, voting, commenting
        </FieldDescription>
      </div>
      <NumberField
        id="linked-count"
        aria-describedby="linked-count-hint"
        value={count}
        onChange={setCount}
        errorMessage={count !== null && count < 0 ? 'Must be at least 0' : null}
        className="w-28 shrink-0"
      />
    </div>
  );
};

export const LinkedDescriptionAndError: Story = {
  render: () => <LinkedDescriptionDemo />,
};

// An error the caller shows itself, without the alert role of `errorMessage`.
export const InvalidFromCaller: Story = {
  render: () => (
    <div className="flex w-72 flex-col gap-1">
      <NumberField
        label="Votes per person"
        defaultValue={2.5}
        aria-invalid
        aria-describedby="votes-error"
      />
      <p id="votes-error" className="text-sm text-destructive">
        Enter a whole number of at least 1.
      </p>
    </div>
  ),
};

// Type only "-" or "." and tab away: the box empties, since that text holds
// no value and the field would otherwise show something the form won't save.
const IncompleteInputDemo = () => {
  const [amount, setAmount] = useState<number | null>(null);

  return (
    <NumberField
      label="Amount"
      description={`Saved value: ${amount ?? 'none'}`}
      value={amount}
      onChange={setAmount}
      className="w-72"
    />
  );
};

export const IncompleteInputClearsOnBlur: Story = {
  render: () => <IncompleteInputDemo />,
};
