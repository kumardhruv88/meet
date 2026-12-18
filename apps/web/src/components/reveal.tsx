'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

/**
 * Fades and lifts its content in the first time it scrolls into view. The hidden state is
 * CSS-only (`.wa-reveal`, when scripting is on and motion is welcome), so content stays
 * visible without JS or with reduced motion.
 */
export function Reveal({
  as: Tag = 'div',
  index = 0,
  variant = 'rise',
  className = '',
  children,
}: {
  as?: 'div' | 'li';
  /** `tilt` lifts the item out of the page in 3D; `rise` is a plain fade-up. */
  variant?: 'rise' | 'tilt';
  /** Position in a group: staggers items that enter the viewport together. */
  index?: number;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement & HTMLLIElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (node === null) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting === true) {
          node.dataset.shown = '';
          observer.disconnect();
        }
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.15 },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);

  const style = { '--wa-delay': `${String(index * 120)}ms` } as CSSProperties;
  return (
    <Tag
      ref={ref}
      className={`wa-reveal ${variant === 'tilt' ? 'wa-tilt' : ''} ${className}`}
      style={style}
    >
      {children}
    </Tag>
  );
}
