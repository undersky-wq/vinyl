'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { setLayoutProperties } from '../lib/layout-measurement';

export function PlaylistRailItems({ children }: { children: ReactNode }) {
  const items = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const content = items.current;
    const rail = content?.parentElement;
    if (!content || !rail) return;
    const measure = () => setLayoutProperties(rail, {
      '--playlist-content-height': `${content.getBoundingClientRect().height}px`,
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  return <div ref={items} className="playlist-rail-items">{children}</div>;
}
