import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { normalizeSiteLang } from '../../lib/language';
import { DjWorkspace } from './workspace';
import { PaperSectionShell } from '../../components/paper-section-shell';
import { getCurrentUser, getHomeReleases } from '../../lib/api';
import { countCollectionStyles } from '../../lib/collection-genres';

export const metadata = { title: 'DJ — MityaDima' };

export default async function DjPage({ searchParams }: { searchParams: Promise<{ playlist?: string | string[] }> }) {
  const cookieStore = await cookies();
  const lang = normalizeSiteLang(cookieStore.get('site-lang')?.value);
  const session = cookieStore.get('vinyl_session')?.value;
  const cookie = session && `vinyl_session=${session}`;
  if (!cookie || !await getCurrentUser(cookie)) redirect('/profile?mode=login');
  const { playlist } = await searchParams;
  const playlistId = typeof playlist === 'string' ? playlist : undefined;
  const query = new URLSearchParams({ summary: 'true', catalog: 'true' });
  const releases = await getHomeReleases(query, cookie).catch(() => []);
  return <PaperSectionShell lang={lang} section="dj" djPlaylistId={playlistId}>
    <DjWorkspace lang={lang} playlist={playlistId} styles={countCollectionStyles(releases)} releaseCount={releases.length} />
  </PaperSectionShell>;
}
