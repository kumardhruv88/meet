import type { Meta, StoryObj } from '@storybook/react-vite';
import { Settings } from 'lucide-react';
import { Button } from '../components/Button.js';
import { Dialog, DialogClose } from '../components/Dialog.js';
import { IconButton } from '../components/IconButton.js';
import { useToast } from '../components/Toast.js';
import { Tooltip } from '../components/Tooltip.js';

const meta = { title: 'Overlays/Overview' } satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const TooltipStory: Story = {
  name: 'Tooltip',
  render: () => (
    <Tooltip content="Room settings">
      <IconButton label="Settings" icon={<Settings />} />
    </Tooltip>
  ),
};

export const DialogStory: Story = {
  name: 'Dialog',
  render: () => (
    <Dialog
      title="End the room for everyone?"
      description="Playback stops and everyone returns to the lobby."
      trigger={<Button variant="danger">End room</Button>}
      footer={
        <>
          <DialogClose>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
          <Button variant="danger">End for everyone</Button>
        </>
      }
    />
  ),
};

function ToastDemo() {
  const toast = useToast();
  return (
    <div className="flex gap-2">
      <Button
        variant="secondary"
        onClick={() => toast.show({ title: 'Link copied', tone: 'success' })}
      >
        Success
      </Button>
      <Button
        variant="secondary"
        onClick={() =>
          toast.show({ title: 'Connection lost', description: 'Reconnecting…', tone: 'error' })
        }
      >
        Error
      </Button>
    </div>
  );
}

export const Toasts: Story = { render: () => <ToastDemo /> };
