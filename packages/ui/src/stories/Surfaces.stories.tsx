import type { Meta, StoryObj } from '@storybook/react-vite';
import { Film, Monitor, Plus } from 'lucide-react';
import { Badge } from '../components/Badge.js';
import { IconButton } from '../components/IconButton.js';
import { ListRow } from '../components/ListRow.js';
import { Panel } from '../components/Panel.js';

const meta = { title: 'Surfaces/Panel' } satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const SourcePicker: Story = {
  render: () => (
    <Panel
      title="Sources"
      action={<IconButton label="Add source" icon={<Plus />} size="sm" />}
      className="w-80"
    >
      <div className="flex flex-col gap-1">
        <ListRow icon={<Monitor />} value="1080p" shortcut="⌘1" selected>
          Screen share
        </ListRow>
        <ListRow icon={<Film />} trailing={<Badge tone="success">Synced</Badge>}>
          YouTube
        </ListRow>
      </div>
    </Panel>
  ),
};

export const Tinted: Story = {
  render: () => (
    <Panel title="Now watching" tinted className="w-80">
      <p className="text-sm text-fg-2">Everyone is in sync.</p>
    </Panel>
  ),
};
