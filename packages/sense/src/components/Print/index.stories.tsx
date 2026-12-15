import { Button } from '@op/sense/Button';
import {
  PrintDocument,
  PrintFillCircle,
  PrintMachineNumber,
  PrintMachineNumberCaption,
  PrintPage,
  PrintRegistrationMarks,
  PrintSection,
} from '@op/sense/Print';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

const meta: Meta<typeof PrintDocument> = {
  title: 'Composites/Print',
  component: PrintDocument,
  tags: ['autodocs'],
};

export default meta;

type Story = StoryObj<typeof PrintDocument>;

// US Letter, in print pixels.
const LETTER = { width: 816, height: 1056 };

const CHOICES = ['Street trees', 'Bike lanes', 'Library hours'];

// A page positions its content absolutely, in print pixels.
const SamplePage = ({ number }: { number: string }) => (
  <PrintPage size={LETTER} className="font-sans text-foreground">
    <PrintRegistrationMarks size={16} inset={24} />
    <div className="absolute start-16 end-16 top-16 flex flex-col gap-6">
      <h1 className="font-serif text-headline">Sample form</h1>
      <p className="flex items-center gap-2">
        Fill the circle completely
        <PrintFillCircle diameter={20} filled />
      </p>
      <ul className="flex flex-col">
        {CHOICES.map((choice) => (
          <li
            key={choice}
            className="flex items-center justify-between border-b py-3"
          >
            {choice}
            <PrintFillCircle diameter={20} strokeWidth={1.5} />
          </li>
        ))}
      </ul>
    </div>
    <PrintMachineNumber
      className="absolute end-16 bottom-12"
      fontSize={16}
      height={11.25}
    >
      <PrintMachineNumberCaption>No. </PrintMachineNumberCaption>
      <span dir="ltr">{number}</span>
    </PrintMachineNumber>
  </PrintPage>
);

// How it's used in the app: the document mounts when the person asks for a
// print, and the print dialog opens when the document reports it is ready.
const PrintDemo = () => {
  const [isPrinting, setIsPrinting] = useState(false);

  return (
    <>
      <Button onClick={() => setIsPrinting(true)}>Print two pages</Button>
      {isPrinting ? (
        <PrintDocument
          pageSize={LETTER}
          onReady={() => {
            window.print();
            setIsPrinting(false);
          }}
        >
          <SamplePage number="000001" />
          <SamplePage number="000002" />
        </PrintDocument>
      ) : null}
    </>
  );
};

/** The document is hidden on screen. The button mounts it and opens the print dialog. */
export const Document: Story = {
  render: () => <PrintDemo />,
};

const ARTICLES = ['Street trees', 'Bike lanes', 'Library hours'];

const PARAGRAPH =
  'The text of a section flows over as many pages as it needs, on the paper the reader picks in the print dialog. ';

// Flowing content: no page size, a margin on every page, and each section
// from a new page.
const FlowingPrintDemo = () => {
  const [isPrinting, setIsPrinting] = useState(false);

  return (
    <>
      <Button onClick={() => setIsPrinting(true)}>Print three articles</Button>
      {isPrinting ? (
        <PrintDocument
          pageMargin="16mm"
          className="font-sans text-foreground"
          onReady={() => {
            window.print();
            setIsPrinting(false);
          }}
        >
          {ARTICLES.map((title) => (
            <PrintSection key={title} className="flex flex-col gap-4">
              <h1 className="font-serif text-headline">{title}</h1>
              {Array.from({ length: 12 }, (_, index) => (
                <p key={index}>{PARAGRAPH.repeat(6)}</p>
              ))}
            </PrintSection>
          ))}
        </PrintDocument>
      ) : null}
    </>
  );
};

/** Sections flow over pages; each one starts on a new page. */
export const FlowingDocument: Story = {
  render: () => <FlowingPrintDemo />,
};

/**
 * A page outside a document shows on screen, which suits a preview. Storybook
 * has no E-13B face, so the number falls back to a monospace face here.
 */
export const Page: Story = {
  render: () => (
    <div className="w-fit border">
      <SamplePage number="000001" />
    </div>
  ),
};

export const FillCircles: Story = {
  render: () => (
    <div className="flex items-center gap-4">
      <PrintFillCircle diameter={20} strokeWidth={1.5} />
      <PrintFillCircle diameter={20} filled />
    </div>
  ),
};
