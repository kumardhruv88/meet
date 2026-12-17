import { Slider as RadixSlider } from 'radix-ui';
import { useState } from 'react';
import { cn, focusRing } from '../lib/cn.js';

export interface SliderProps {
  /** Accessible name, e.g. "Movie volume". */
  label: string;
  value?: number;
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  /** Fires once when the user releases the thumb (use for persisting). */
  onValueCommit?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** Dims the track, e.g. for a muted mixer channel. */
  muted?: boolean;
  /** Human-readable value for screen readers, e.g. `v => `${v} percent``. */
  formatValue?: (value: number) => string;
  className?: string;
}

export function Slider({
  label,
  value,
  defaultValue,
  onValueChange,
  onValueCommit,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  muted = false,
  formatValue,
  className,
}: SliderProps) {
  // Track uncontrolled changes so aria-valuetext stays in sync with the thumb.
  const [uncontrolled, setUncontrolled] = useState(defaultValue ?? min);
  const current = value ?? uncontrolled;
  return (
    <RadixSlider.Root
      className={cn(
        'relative flex h-5 w-full touch-none select-none items-center',
        (muted || disabled) && 'opacity-50',
        className,
      )}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      {...(value === undefined ? {} : { value: [value] })}
      {...(defaultValue === undefined ? {} : { defaultValue: [defaultValue] })}
      onValueChange={(values) => {
        const next = values[0];
        if (next === undefined) return;
        if (value === undefined) setUncontrolled(next);
        onValueChange?.(next);
      }}
      onValueCommit={(values) => {
        if (values[0] !== undefined) onValueCommit?.(values[0]);
      }}
    >
      <RadixSlider.Track className="relative h-1 grow overflow-hidden rounded-full bg-white/12">
        <RadixSlider.Range className="absolute h-full rounded-full bg-accent" />
      </RadixSlider.Track>
      <RadixSlider.Thumb
        aria-label={label}
        aria-valuetext={formatValue?.(current)}
        className={cn(
          'block size-3.5 rounded-full bg-accent ring-2 ring-bg transition-transform hover:scale-110',
          focusRing,
        )}
      />
    </RadixSlider.Root>
  );
}
