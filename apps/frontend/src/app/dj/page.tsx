import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { normalizeSiteLang } from '../../lib/language';
import { DjWorkspace } from './workspace';
import { getCurrentUser, getHomeReleases } from '../../lib/api';
import { countCollectionStyles } from '../../lib/collection-genres';
import { normalizeDjLoadSettings } from '../../lib/dj-settings';
import { getRequestSiteSettings } from '../../lib/server-site-settings';

export const metadata = { title: 'DJ — MityaDima' };

export default async function DjPage() {
  const cookieStore = await cookies();
  const lang = normalizeSiteLang(cookieStore.get('site-lang')?.value);
  const session = cookieStore.get('vinyl_session')?.value;
  const cookie = session && `vinyl_session=${session}`;
  const [user, settings] = await Promise.all([
    cookie ? getCurrentUser(cookie) : null,
    getRequestSiteSettings().catch(() => null),
  ]);
  const guestAccess = settings?.allowGuestDj === true;
  if (!user && !guestAccess) redirect('/profile?mode=login');
  const query = new URLSearchParams({ summary: 'true', catalog: 'true' });
  const releases = await getHomeReleases(query, user ? cookie : undefined).catch(() => []);
  return <DjWorkspace lang={lang} styles={countCollectionStyles(releases)} releaseCount={releases.length} loadSettings={normalizeDjLoadSettings(settings)} />;
}
