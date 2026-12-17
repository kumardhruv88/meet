import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test/axe.js';
import { Button } from './Button.js';
import { Dialog, DialogClose } from './Dialog.js';
import { Select } from './Select.js';
import { ToastProvider, useToast, type ToastOptions } from './Toast.js';
import { Tooltip, TooltipProvider } from './Tooltip.js';

describe('Tooltip', () => {
  it('appears on keyboard focus and hides on Escape', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="Mute (M)">
          <button type="button">Mic</button>
        </Tooltip>
      </TooltipProvider>,
    );
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Mic' })).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Mute (M)');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });
  });

  it('describes its trigger for screen readers when controlled open', async () => {
    const { baseElement } = render(
      <TooltipProvider>
        <Tooltip content="Share your screen" open side="bottom">
          <button type="button">Share</button>
        </Tooltip>
      </TooltipProvider>,
    );
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Share your screen');
    expect(screen.getByRole('button', { name: 'Share' })).toHaveAccessibleDescription(
      'Share your screen',
    );
    await expectNoA11yViolations(baseElement);
  });

  it('reports open changes', async () => {
    const onOpenChange = vi.fn();
    render(
      <TooltipProvider delayDuration={0}>
        <Tooltip content="Hint" onOpenChange={onOpenChange}>
          <button type="button">Target</button>
        </Tooltip>
      </TooltipProvider>,
    );
    await userEvent.tab();
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(true);
    });
  });
});

describe('Dialog', () => {
  function ConfirmEnd({ onConfirm }: { onConfirm: () => void }) {
    return (
      <Dialog
        title="End the party for everyone?"
        description="Everyone will be disconnected."
        trigger={<Button>End</Button>}
        footer={
          <>
            <DialogClose>
              <Button>Cancel</Button>
            </DialogClose>
            <Button variant="primary" onClick={onConfirm}>
              End for all
            </Button>
          </>
        }
      >
        <p>Chat history is kept.</p>
      </Dialog>
    );
  }

  it('opens from its trigger, traps focus, and is named and described', async () => {
    const { baseElement } = render(<ConfirmEnd onConfirm={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'End' }));
    const dialog = await screen.findByRole('dialog', { name: 'End the party for everyone?' });
    expect(dialog).toHaveAccessibleDescription('Everyone will be disconnected.');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await expectNoA11yViolations(baseElement);
  });

  it('closes on Escape and returns focus to the trigger', async () => {
    render(<ConfirmEnd onConfirm={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'End' });
    await userEvent.click(trigger);
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it('closes via the close button and footer DialogClose', async () => {
    render(<ConfirmEnd onConfirm={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'End' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await userEvent.click(screen.getByRole('button', { name: 'End' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('runs footer actions', async () => {
    const onConfirm = vi.fn();
    render(<ConfirmEnd onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole('button', { name: 'End' }));
    await userEvent.click(await screen.findByRole('button', { name: 'End for all' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('supports controlled open state without a trigger or description', async () => {
    function Controlled() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <span data-testid="state">{String(open)}</span>
          <Dialog
            title="Settings"
            open={open}
            onOpenChange={setOpen}
            size="lg"
            closeLabel="Close settings"
          >
            body
          </Dialog>
        </>
      );
    }
    render(<Controlled />);
    const dialog = await screen.findByRole('dialog', { name: 'Settings' });
    expect(dialog).not.toHaveAttribute('aria-describedby');
    await userEvent.click(screen.getByRole('button', { name: 'Close settings' }));
    expect(screen.getByTestId('state')).toHaveTextContent('false');
  });

  it('can start open', async () => {
    render(<Dialog title="Welcome" defaultOpen size="sm" />);
    expect(await screen.findByRole('dialog', { name: 'Welcome' })).toBeInTheDocument();
  });
});

describe('Toast', () => {
  function Trigger({ options }: { options: ToastOptions }) {
    const toast = useToast();
    return (
      <button type="button" onClick={() => toast.show(options)}>
        notify
      </button>
    );
  }

  it('announces a toast and dismisses it with the close button', async () => {
    render(
      <ToastProvider>
        <Trigger
          options={{ title: 'Link copied', description: 'Share it with friends', tone: 'success' }}
        />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'notify' }));
    const toast = await screen.findByText('Link copied');
    expect(screen.getByText('Share it with friends')).toBeInTheDocument();
    expect(toast.closest('li')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    await waitFor(() => {
      expect(screen.queryByText('Link copied')).not.toBeInTheDocument();
    });
  });

  it('auto-dismisses after its duration', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = renderHook(() => useToast(), {
        wrapper: ({ children }) => <ToastProvider>{children}</ToastProvider>,
      });
      act(() => {
        result.current.show({ title: 'Reconnected', duration: 1_000 });
      });
      expect(screen.getByText('Reconnected')).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_500);
      });
      await waitFor(() => {
        expect(screen.queryByText('Reconnected')).not.toBeInTheDocument();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps at most three toasts and supports dismiss by id', () => {
    const { result } = renderHook(() => useToast(), {
      wrapper: ({ children }) => <ToastProvider>{children}</ToastProvider>,
    });
    let firstIds: number[] = [];
    act(() => {
      firstIds = ['one', 'two', 'three', 'four'].map((title) =>
        result.current.show({ title, tone: 'error' }),
      );
    });
    expect(new Set(firstIds).size).toBe(4);
    expect(screen.queryByText('one')).not.toBeInTheDocument();
    expect(screen.getByText('four')).toBeInTheDocument();
    act(() => {
      result.current.dismiss(firstIds[3] ?? -1);
    });
    expect(screen.getByText('two')).toBeInTheDocument();
  });

  it('throws a clear error outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useToast())).toThrow(/inside <ToastProvider>/);
    vi.restoreAllMocks();
  });
});

describe('Select', () => {
  const options = [
    { value: '720p', label: '720p' },
    { value: '1080p', label: '1080p' },
    { value: '1440p', label: '1440p (Pro)', disabled: true },
  ];

  it('is labelled and changes value with the keyboard', async () => {
    const onValueChange = vi.fn();
    render(
      <Select
        label="Resolution"
        options={options}
        defaultValue="720p"
        onValueChange={onValueChange}
      />,
    );
    const trigger = screen.getByRole('combobox', { name: 'Resolution' });
    expect(trigger).toHaveTextContent('720p');
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const listbox = await screen.findByRole('listbox');
    expect(listbox).toBeInTheDocument();
    expect(screen.getByRole('option', { name: '1440p (Pro)' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('1080p');
    expect(trigger).toHaveTextContent('1080p');
  });

  it('shows a placeholder and respects disabled', async () => {
    const { container } = render(
      <Select
        label="Microphone"
        hideLabel
        options={options}
        placeholder="Choose a device"
        disabled
        name="mic"
      />,
    );
    const trigger = screen.getByRole('combobox', { name: 'Microphone' });
    expect(trigger).toHaveTextContent('Choose a device');
    expect(trigger).toBeDisabled();
    await expectNoA11yViolations(container);
  });

  it('works as a controlled component', () => {
    render(<Select label="FPS" options={[{ value: '60', label: '60' }]} value="60" />);
    expect(screen.getByRole('combobox', { name: 'FPS' })).toHaveTextContent('60');
  });
});
