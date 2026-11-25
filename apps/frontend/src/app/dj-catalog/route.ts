import { cookies } from 'next/headers';
import { getCurrentUser, getDjTrackAnalyses, getHomeReleases, getPlaylist, getPlaylistSummaries } from '../../lib/api';
import type { DjTrackAnalysis } from '../../types';

function withAnalyses<T extends { audioFileId?: string; audioRevision?: string }>(tracks: T[], analyses: DjTrackAnalysis[] | null) {
  const byRevision = new Map(analyses?.map((entry) => [`${entry.audioFileId} ${entry.audioRevision}`, entry]));
  return tracks.map(track => ({
    ...track,
    analysis: byRevision.get(`${track.audioFileId} ${track.audioRevision}`) ?? null,
  }));
}

export async function GET(request: Request) {
  const session = (await cookies()).get('vinyl_session')?.value;
  const cookie = session ? `vinyl_session=${session}` : undefined;
  const playlistId = new URL(request.url).searchParams.get('playlist');
  const options = { headers: { 'Cache-Control': 'private, no-store' } };
  try {
    if (!cookie || !await getCurrentUser(cookie)) {
      return Response.json({ error: 'Войди, чтобы открыть DJ' }, { ...options, status: 401 });
    }
    const analysisRequest = getDjTrackAnalyses(cookie).catch(() => null);
    if (playlistId) {
      const [playlist, playlists, analyses] = await Promise.all([
        getPlaylist(encodeURIComponent(playlistId), cookie),
        getPlaylistSummaries(cookie).catch(() => []),
        analysisRequest,
      ]);
      const tracks = playlist.items.map(({ track }) => {
        const audio = track.audioFiles.find(file => file.storageUrl);
        return {
          id: track.id,
          title: track.title,
          artist: track.artists.join(', ') || track.release.artist,
          durationRaw: track.durationRaw,
          durationSec: track.durationSec,
          cover: track.release.coverThumbStorageUrl || track.release.coverStorageUrl || track.release.coverImageUrl,
          audioUrl: audio?.storageUrl,
          audioFileId: audio?.id,
          audioRevision: audio?.updatedAt,
        };
      }).filter(track => track.audioUrl);
      return Response.json({
        tracks: withAnalyses(tracks, analyses),
        canSaveAnalysis: analyses !== null,
        playlists: playlists.map(({ id, name }) => ({ id, name })),
        playlist: { id: playlist.id, name: playlist.name },
      }, options);
    }

    const [releases, playlists, analyses] = await Promise.all([
      getHomeReleases(undefined, cookie),
      getPlaylistSummaries(cookie).catch(() => []),
      analysisRequest,
    ]);
    const tracks = releases.flatMap(release => release.tracks.filter(track => track.audioUrl).map(track => ({
      id: track.id,
      title: track.title,
      artist: track.artists?.join(', ') || release.artist,
      durationRaw: track.durationRaw,
      durationSec: track.durationSec,
      cover: release.coverThumbStorageUrl || release.coverStorageUrl || release.coverImageUrl,
      styles: release.styles,
      audioUrl: track.audioUrl,
      audioFileId: track.audioFileId,
      audioRevision: track.audioRevision,
    })));
    return Response.json({
      tracks: withAnalyses(tracks, analyses),
      canSaveAnalysis: analyses !== null,
      playlists: playlists.map(({ id, name }) => ({ id, name })),
    }, options);
  } catch {
    return Response.json({ error: 'Не удалось загрузить треки Vinyl' }, { ...options, status: 502 });
  }
}
