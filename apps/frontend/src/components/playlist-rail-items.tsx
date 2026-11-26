'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { setLayoutProperties } from '../lib/layout-measurement';

type RailPosition = { playlist: string; top: number; scrollTop: number };
let outgoingRail: RailPosition | null = null;

export function rememberPlaylistRail(playlist: string) {
  outgoingRail = null;
  const rail = document.getElementById('paper-playlists-panel');
  if (!rail || rail.dataset.open !== 'true' || getComputedStyle(rail).visibility !== 'visible') return;
  const bounds = rail.getBoundingClientRect();
  if (bounds.width > 0) outgoingRail = { playlist, top: bounds.top, scrollTop: rail.scrollTop };
}

export function PlaylistRailItems({ children, continuePlaylist }: { children: ReactNode; continuePlaylist?: string }) {
  const items = useRef<HTMLDivElement>(null);
  const entryPlaylist = useRef(continuePlaylist);
  const entryPosition = useRef<RailPosition | null | undefined>(undefined);

  useLayoutEffect(() => {
    const content = items.current;
    const rail = content?.parentElement;
    if (!content || !rail) return;
    const measure = () => setLayoutProperties(rail, {
      '--playlist-content-height': `${content.getBoundingClientRect().height}px`,
    });
    measure();
    if (entryPosition.current === undefined && entryPlaylist.current) {
      entryPosition.current = outgoingRail?.playlist === entryPlaylist.current ? outgoingRail : null;
      outgoingRail = null;
    }
    let motion: Animation | undefined;
    const position = entryPosition.current;
    if (position) {
      rail.dataset.continued = '';
      const shift = position.top - rail.getBoundingClientRect().top;
      rail.scrollTop = position.scrollTop;
      if (Math.abs(shift) > .5 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        motion = rail.animate([{ transform: `translateY(${shift}px)` }, { transform: 'none' }], {
          duration: 800, easing: 'cubic-bezier(.16,1,.3,1)',
        });
      }
    }
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => { observer.disconnect(); motion?.cancel(); };
  }, []);

  return <div ref={items} className="playlist-rail-items">{children}</div>;
}
