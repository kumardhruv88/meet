import type { Meta, StoryObj } from '@storybook/react-vite';
import { Mic, MicOff, PhoneOff, Plus } from 'lucide-react';
import { Button } from '../components/Button.js';
import { IconButton } from '../components/IconButton.js';

const meta = {
  title: 'Actions/Button',
  component: Button,
  args: { children: 'Start watching', variant: 'primary', size: 'md' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['primary', 'secondary', 'ghost', 'danger'] },
    size: { control: 'inline-radio', options: ['sm', 'md', 'lg'] },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {};
export const Secondary: Story = { args: { variant: 'secondary', children: 'Invite' } };
export const Ghost: Story = { args: { variant: 'ghost', children: 'Cancel' } };
export const Danger: Story = { args: { variant: 'danger', children: 'End for everyone' } };
export const Loading: Story = { args: { loading: true, children: 'Joining' } };
export const Disabled: Story = { args: { disabled: true } };

export const IconButtons: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <IconButton label="Mute microphone" icon={<Mic />} />
      <IconButton label="Unmute microphone" icon={<MicOff />} pressed tone="accent" />
      <IconButton label="Add" icon={<Plus />} size="sm" />
      <IconButton label="Leave room" icon={<PhoneOff />} tone="accent" size="lg" />
    </div>
  ),
};
