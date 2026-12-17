'use client';

import dynamic from 'next/dynamic';

/** Pre-join only makes sense in a browser (camera, mic, saved device choices): skip SSR. */
export const PreJoinClient = dynamic(() => import('./prejoin').then((m) => m.PreJoin), {
  ssr: false,
  loading: () => (
    <div className="aspect-video w-full max-w-3xl animate-pulse rounded-2xl bg-white/[0.04] motion-reduce:animate-none" />
  ),
});
