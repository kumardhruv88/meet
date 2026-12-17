import { Avatar as RadixAvatar } from 'radix-ui';
import { cn } from '../lib/cn.js';

export interface AvatarProps {
  name: string;
  src?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Coral ring while the person is talking. */
  speaking?: boolean;
  className?: string;
}

const sizes = {
  xs: 'size-5 text-[9px]',
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-16 text-lg',
} as const;

/** Up to two initials from a display name ("Priya Sharma" → "PS"). */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words.at(-1)] : [words[0]];
  return letters
    .map((w) => (w === undefined ? '' : (Array.from(w)[0] ?? '')))
    .join('')
    .toUpperCase();
}

export function Avatar({ name, src, size = 'md', speaking = false, className }: AvatarProps) {
  return (
    <RadixAvatar.Root
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-solid font-semibold text-fg-1 transition-shadow duration-200',
        speaking && 'ring-2 ring-accent shadow-accent',
        sizes[size],
        className,
      )}
      data-speaking={speaking || undefined}
    >
      {src === undefined ? null : (
        <RadixAvatar.Image src={src} alt={name} className="size-full object-cover" />
      )}
      <RadixAvatar.Fallback>
        <span role="img" aria-label={name}>
          {initials(name)}
        </span>
      </RadixAvatar.Fallback>
    </RadixAvatar.Root>
  );
}
