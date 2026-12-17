import type { Meta, StoryObj } from '@storybook/react-vite';
import { Search } from 'lucide-react';
import { Input } from '../components/Input.js';
import { Select } from '../components/Select.js';
import { Slider } from '../components/Slider.js';
import { Toggle } from '../components/Toggle.js';

const meta = { title: 'Forms/Overview' } satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Inputs: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-4">
      <Input label="Display name" placeholder="Your name" hint="Shown to everyone in the room" />
      <Input label="Search" hideLabel placeholder="Search movies" leading={<Search />} />
      <Input label="Room code" defaultValue="abc-defg" error="Room codes look like abc-defg-hij" />
    </div>
  ),
};

export const Toggles: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-4">
      <Toggle label="Auto-pause" description="Pause everyone when someone buffers" defaultChecked />
      <Toggle label="Spoiler shield" />
      <Toggle label="Host only" disabled />
    </div>
  ),
};

export const Sliders: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-5">
      <Slider label="Movie volume" defaultValue={80} formatValue={(v) => `${String(v)} percent`} />
      <Slider label="Voice volume" defaultValue={40} muted />
    </div>
  ),
};

export const Selects: Story = {
  render: () => (
    <div className="w-80">
      <Select
        label="Resolution"
        defaultValue="1080"
        options={[
          { value: '720', label: '720p' },
          { value: '1080', label: '1080p' },
          { value: '1440', label: '1440p' },
          { value: '2160', label: '4K', disabled: true },
        ]}
      />
    </div>
  ),
};
