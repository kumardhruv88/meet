import { Switch } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { cn, focusRing } from '../lib/cn.js';

export interface ToggleProps {
  label: ReactNode;
  /** Extra text read after the label (e.g. "Pause everyone when someone buffers"). */
  description?: ReactNode;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** Hide the visible label (it stays available to screen readers). */
  hideLabel?: boolean;
  className?: string;
  name?: string;
}

export function Toggle({
  label,
  description,
  hideLabel = false,
  className,
  ...switchProps
}: ToggleProps) {
  const id = useId();
  const descriptionId = `${id}-description`;
  return (
    <div className={cn('flex items-center justify-between gap-3', className)}>
      <div className={cn('min-w-0', hideLabel && 'sr-only')}>
        <label htmlFor={id} className="block text-sm font-medium text-fg-1">
          {label}
        </label>
        {description === undefined ? null : (
          <p id={descriptionId} className="text-xs text-fg-3">
            {description}
          </p>
        )}
      </div>
      <Switch.Root
        id={id}
        aria-describedby={description === undefined ? undefined : descriptionId}
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full bg-surface-3 transition-colors duration-200 data-[state=checked]:bg-accent disabled:cursor-not-allowed disabled:opacity-50',
          focusRing,
        )}
        {...switchProps}
      >
        <Switch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform duration-200 data-[state=checked]:translate-x-[18px]" />
      </Switch.Root>
    </div>
  );
}
