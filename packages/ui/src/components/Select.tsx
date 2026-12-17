import { Check, ChevronDown } from 'lucide-react';
import { Select as RadixSelect } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { cn, focusRing } from '../lib/cn.js';

export interface SelectOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

export interface SelectProps {
  label: ReactNode;
  hideLabel?: boolean;
  options: readonly SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
  className?: string;
}

/** Labelled dropdown (resolution, FPS, scene transition, audio device). */
export function Select({
  label,
  hideLabel = false,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  disabled = false,
  name,
  className,
}: SelectProps) {
  const labelId = useId();
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <span
        id={labelId}
        className={cn('text-[13px] font-medium text-fg-2', hideLabel && 'sr-only')}
      >
        {label}
      </span>
      <RadixSelect.Root
        disabled={disabled}
        {...(value === undefined ? {} : { value })}
        {...(defaultValue === undefined ? {} : { defaultValue })}
        {...(onValueChange === undefined ? {} : { onValueChange })}
        {...(name === undefined ? {} : { name })}
      >
        <RadixSelect.Trigger
          aria-labelledby={labelId}
          className={cn(
            'inline-flex h-11 items-center justify-between gap-2 rounded-sm border border-line-strong bg-surface-2 px-3 text-sm text-fg-1 data-[placeholder]:text-fg-3 disabled:cursor-not-allowed disabled:opacity-50',
            focusRing,
          )}
        >
          <RadixSelect.Value {...(placeholder === undefined ? {} : { placeholder })} />
          <RadixSelect.Icon className="text-fg-2 [&_svg]:size-4">
            <ChevronDown aria-hidden="true" />
          </RadixSelect.Icon>
        </RadixSelect.Trigger>
        <RadixSelect.Portal>
          <RadixSelect.Content
            position="popper"
            sideOffset={6}
            className="z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-line bg-surface-solid shadow-pop"
          >
            <RadixSelect.Viewport className="p-1">
              {options.map((option) => (
                <RadixSelect.Item
                  key={option.value}
                  value={option.value}
                  {...(option.disabled === undefined ? {} : { disabled: option.disabled })}
                  className="relative flex h-9 cursor-pointer select-none items-center rounded-sm pl-8 pr-3 text-sm text-fg-1 outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-surface-3 data-[disabled]:text-fg-disabled"
                >
                  <RadixSelect.ItemIndicator className="absolute left-2 text-accent [&_svg]:size-4">
                    <Check aria-hidden="true" />
                  </RadixSelect.ItemIndicator>
                  <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                </RadixSelect.Item>
              ))}
            </RadixSelect.Viewport>
          </RadixSelect.Content>
        </RadixSelect.Portal>
      </RadixSelect.Root>
    </div>
  );
}
