/// <reference types="vite/client" />
import type { Preview } from '@storybook/react-vite';
import { ToastProvider } from '../src/components/Toast.js';
import { TooltipProvider } from '../src/components/Tooltip.js';
import './storybook.css';

const preview: Preview = {
  parameters: {
    layout: 'centered',
    backgrounds: { disable: true },
    controls: { expanded: true },
  },
  decorators: [
    (Story) => (
      <TooltipProvider>
        <ToastProvider>
          <div className="wa-glow min-h-[240px] min-w-[360px] p-8 font-sans text-fg-1">
            <Story />
          </div>
        </ToastProvider>
      </TooltipProvider>
    ),
  ],
};

export default preview;
