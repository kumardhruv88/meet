import type { Meta, StoryObj } from '@storybook/react-vite';
import { Avatar } from '../components/Avatar.js';
import { Badge, LiveBadge } from '../components/Badge.js';
import { Chip } from '../components/Chip.js';
import { Skeleton } from '../components/Skeleton.js';
import { Spinner } from '../components/Spinner.js';

const meta = { title: 'Display/Overview' } satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Badges: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <LiveBadge time="00:32:51" />
      <Badge>Host</Badge>
      <Badge tone="accent">Netflix</Badge>
      <Badge tone="success">Synced</Badge>
      <Badge tone="warning">Buffering</Badge>
      <Badge tone="info">4K</Badge>
      <Badge tone="violet">IMDb 8.4</Badge>
    </div>
  ),
};

export const Chips: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Chip selected>Thriller</Chip>
      <Chip>Comedy</Chip>
      <Chip>Under 2h</Chip>
    </div>
  ),
};

export const Avatars: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <Avatar name="Priya Sharma" size="xs" />
      <Avatar name="Arjun Mehta" size="sm" />
      <Avatar name="Sara Khan" speaking />
      <Avatar name="Dev" size="lg" />
    </div>
  ),
};

export const Loading: Story = {
  render: () => (
    <div className="flex w-72 flex-col gap-3">
      <Spinner />
      <Skeleton className="h-36 w-full rounded-md" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
    </div>
  ),
};
