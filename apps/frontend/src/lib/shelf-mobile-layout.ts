function shelfMobileGap(width: number) {
  return Math.max(10, Math.min(16, width * .03));
}

export function shelfMobileNavigationTop(width: number, searchBottom: number) {
  return searchBottom + shelfMobileGap(width) * 2;
}

export function shelfMobileContextTop(searchBottom: number) {
  return searchBottom + 16;
}

export function shelfMobileLayout(width: number, height: number, searchBottom: number, navigationHeight: number, headingHeight: number, playerTop: number, compact: boolean, shelfHeadingGap?: number) {
  const gap = shelfMobileGap(width);
  const navigationTop = shelfMobileNavigationTop(width, searchBottom);
  // APK: context row at 91, first content at 126 (35px later). Anchor this
  // same rhythm to the browser's actual search baseline instead of the URL bar.
  const headingTop = compact ? shelfMobileContextTop(searchBottom) : navigationTop + navigationHeight + Math.max(0, shelfHeadingGap ?? gap);
  const contentTop = compact ? headingTop + 35 : headingTop + headingHeight + gap;
  const contentBottom = Math.max(contentTop + 24, playerTop - gap);
  const available = Math.max(24, contentBottom - contentTop);
  // Reserve All plus several genre rows even when browser toolbars reduce
  // the usable screen. Normal phones shrink only from 180px to at most 160px.
  const minimumPanelHeight = Math.min(96, available * .45);
  const fittedCoverSize = (available - minimumPanelHeight - 28 - gap * 2 - width * .42 * .28) / 1.43;
  const coverSize = Math.max(64, Math.min(compact ? 180 : 160, width * .48, compact ? available * .58 : fittedCoverSize));
  const shelfLift = compact ? 0 : Math.min(40, Math.max(0, (available - 240) * .16));
  const shelfFloor = compact ? contentTop + available * .62 : Math.min(contentBottom - gap, contentTop + gap + 28 + coverSize * .715 + (width + coverSize * .38) * .28) - shelfLift;
  const rightCoverBottom = shelfFloor + coverSize * .715 - (width * .58 + coverSize * .38) * .28;
  const panelHeight = compact ? Math.min(192, available * .64) : Math.min(available, Math.max(minimumPanelHeight, Math.min(192 + shelfLift, contentBottom - rightCoverBottom - gap)));
  return {
    navigationTop, headingTop, contentTop,
    bottom: Math.max(0, height - contentBottom),
    coverSize,
    shelfFloor,
    panelHeight,
  };
}
