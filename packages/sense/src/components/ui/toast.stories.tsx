import { Button } from '@op/sense/Button';
import { DirectionProvider } from '@op/sense/Direction';
import { Toaster, toast } from '@op/sense/Toast';
import type { Meta, StoryObj } from '@storybook/react-vite';

const meta: Meta<typeof Toaster> = {
  title: 'Primitives/Toast',
  component: Toaster,
  tags: ['autodocs'],
  parameters: {
    // Every Toaster shows every toast from the shared manager; an iframe per
    // story keeps the docs page from drawing each toast once per story.
    docs: { story: { inline: false, iframeHeight: 360 } },
  },
};

export default meta;

type Story = StoryObj<typeof Toaster>;

export const Default: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4">
      <Button
        variant="outline"
        onClick={() => {
          const id = toast('Event created', {
            description: 'Friday, July 17 at 10:00 AM',
            action: { label: 'Undo', onClick: () => toast.close(id) },
          });
        }}
      >
        Show toast
      </Button>
      <Button variant="outline" onClick={() => toast.success('Changes saved')}>
        Success
      </Button>
      <Button
        variant="outline"
        onClick={() => toast.info('A new version is available')}
      >
        Info
      </Button>
      <Button
        variant="outline"
        onClick={() => toast.warning('Storage is almost full')}
      >
        Warning
      </Button>
      <Button
        variant="outline"
        onClick={() => toast.error('Something went wrong')}
      >
        Error
      </Button>
      <Toaster />
    </div>
  ),
};

const showStack = () => {
  toast('Draft saved', { duration: 0 });
  toast.success('Proposal submitted', {
    description: 'Reviewers will see it when the review phase opens.',
    duration: 0,
  });
  toast.info('Link copied', {
    description:
      'https://common.oneproject.org/decisions/participatory-budgeting-2026/proposals/a-very-long-identifier-without-any-spaces-1234567890',
    duration: 0,
  });
  const id = toast('Proposal moved to review', {
    description: 'The author has been notified.',
    action: { label: 'Undo', onClick: () => toast.close(id) },
    duration: 0,
  });
};

/** Four toasts that never auto-dismiss, at different heights, including an action and an unbroken URL. Hover the stack to expand it. */
export const Stacked: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4">
      <Button variant="outline" onClick={showStack}>
        Show stack
      </Button>
      <Button variant="ghost" onClick={() => toast.close()}>
        Clear all
      </Button>
      <Toaster />
    </div>
  ),
};

/** `closeLabel` sets the close button's accessible name. The app passes a translated string; here it is Spanish. Inspect the close button in the A11y panel. */
export const TranslatedCloseLabel: Story = {
  render: () => (
    <div className="flex flex-wrap gap-4">
      <Button
        variant="outline"
        onClick={() => toast.success('Cambios guardados', { duration: 0 })}
      >
        Show toast
      </Button>
      <Toaster closeLabel="Cerrar" />
    </div>
  ),
};

/** Inside an RTL `DirectionProvider` the stack sits in the bottom-left corner on wide screens and swipes away down or to the left. */
export const RightToLeft: Story = {
  render: () => (
    <DirectionProvider direction="rtl">
      <div dir="rtl" className="flex flex-wrap gap-4">
        <Button
          variant="outline"
          onClick={() => {
            toast('تم حفظ المسودة', { duration: 0 });
            toast.success('تم إرسال المقترح', {
              description: 'سيراه المراجعون عند بدء مرحلة المراجعة.',
              duration: 0,
            });
          }}
        >
          عرض الإشعارات
        </Button>
        <Toaster closeLabel="إغلاق" />
      </div>
    </DirectionProvider>
  ),
};
