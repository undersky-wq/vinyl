export const MAX_SELECTED_STYLES = 5;
export const allGenresLabel = (ru: boolean) => ru ? 'Все жанры' : 'All genres';

export function countCollectionStyles(releases: { styles: string[] }[]) {
  const counts = new Map<string, number>();
  for (const release of releases) {
    for (const style of new Set(release.styles.filter(Boolean))) {
      counts.set(style, (counts.get(style) || 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
