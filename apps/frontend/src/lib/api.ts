import {
  AuthUser,
  AuthSettings,
  SiteSettings,
  DjTrackAnalysis,
  HomeRelease,
  HomeReleaseApi,
  LibraryFeedResponse,
  Playlist,
  PlaylistSummary,
  ProfileStats,
  Release,
  SearchSuggestion,
  TimelineComment,
  Track,
  UserProfile,
} from '../types';
import type { PlayerTrack } from '../providers/player-provider';
import { uploadFormData } from './upload-form-data';

const API_URL =
  typeof window === 'undefined'
    ? process.env.API_URL_INTERNAL || process.env.NEXT_PUBLIC_API_URL || 'http://backend:3001/api'
    : '/api';

async function delay(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

class NonRetriableApiError extends Error {}

export type AudioBackfillStatus = {
  id: string | null;
  status: 'idle' | 'running' | 'completed' | 'failed';
  total: number;
  processed: number;
  updated: number;
  waveformUpdated: number;
  skipped: number;
  failed: number;
  error?: string;
};

export type AudioNormalizeStatus = {
  id: string | null;
  status: 'idle' | 'running' | 'completed' | 'failed';
  total: number;
  processed: number;
  normalized: number;
  skipped: number;
  failed: number;
  error?: string;
};

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text.trim()) {
    return null as T;
  }

  return JSON.parse(text) as T;
}

async function getResponseErrorMessage(response: Response, fallback: string) {
  const text = await response.text();
  if (!text.trim()) {
    return fallback;
  }

  try {
    const payload = JSON.parse(text) as { message?: string | string[]; error?: string };
    if (Array.isArray(payload.message)) {
      return payload.message.join(', ');
    }
    return payload.message || payload.error || fallback;
  } catch {
    return text;
  }
}

async function fetchJson<T>(path: string, init?: RequestInit, retries = 2): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(`${API_URL}${path}`, {
        cache: 'no-store',
        credentials: 'include',
        ...init,
      });

      if (!response.ok) {
        if (response.status >= 400 && response.status < 500) {
          throw new NonRetriableApiError(`Request failed with status ${response.status}`);
        }

        throw new Error(`Request failed with status ${response.status}`);
      }

      return parseJsonResponse<T>(response);
    } catch (error) {
      lastError = error;
      if (error instanceof NonRetriableApiError) {
        break;
      }

      if (attempt < retries) {
        await delay(attempt * 1000);
      }
    }
  }

  throw lastError;
}

export async function getReleases(searchParams?: URLSearchParams, cookieHeader?: string) {
  const suffix = searchParams?.toString() ? `?${searchParams.toString()}` : '';
  return fetchJson<Release[]>(`/releases${suffix}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getLibraryReleasesFeed(searchParams?: URLSearchParams, cookieHeader?: string) {
  const suffix = searchParams?.toString() ? `?${searchParams.toString()}` : '';
  return fetchJson<LibraryFeedResponse>(`/releases/library-feed${suffix}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

function mapHomeRelease(release: HomeReleaseApi): HomeRelease {
  const orderedTracks = [...release.tracks].sort((left, right) =>
    (left.position || '').localeCompare(right.position || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    }),
  );
  return {
    id: release.id,
    tracksLoaded: release.tracksLoaded,
    trackCount: release.trackCount,
    trackSearchText: release.trackSearchText,
    isMix: release.isMix,
    isOriginal: release.isOriginal,
    audioComplete: release.audioComplete ?? (
      release.tracks.length > 0 && release.tracks.every((track) => track.audioFiles.length > 0)
    ),
    artist: release.artist,
    labels: release.labels || [],
    title: release.title,
    year: release.year,
    styles: release.styles,
    coverStorageUrl: release.coverStorageUrl,
    coverThumbStorageUrl: release.coverThumbStorageUrl,
    coverMediumStorageUrl: release.coverMediumStorageUrl,
    coverImageUrl: release.coverImageUrl,
    backCoverUrl: release.backCoverUrl,
    secondCoverUrl: release.secondCoverUrl,
    secondBackCoverUrl: release.secondBackCoverUrl,
    backCoverThumbUrl: release.backCoverThumbUrl,
    backCoverMediumUrl: release.backCoverMediumUrl,
    secondCoverThumbUrl: release.secondCoverThumbUrl,
    secondCoverMediumUrl: release.secondCoverMediumUrl,
    secondBackCoverThumbUrl: release.secondBackCoverThumbUrl,
    secondBackCoverMediumUrl: release.secondBackCoverMediumUrl,
    images: release.images,
    tracks: orderedTracks.map((track) => {
      const audio = track.audioFiles.find((file) => file.storageUrl);
      return {
        id: track.id,
        title: track.title,
        artists: track.artists || [],
        bpm: track.bpm ?? null,
        key: track.key ?? null,
        position: track.position,
        waveformData: Array.isArray(track.waveformData)
          ? track.waveformData.filter((value): value is number => typeof value === 'number')
          : [],
        audioUrl: audio?.storageUrl || '',
        audioFileId: audio?.id,
        audioRevision: audio?.updatedAt,
        durationRaw: track.durationRaw,
        durationSec: track.durationSec,
      };
    }),
  };
}

export async function getHomeReleases(searchParams?: URLSearchParams, cookieHeader?: string) {
  const suffix = searchParams?.toString() ? `?${searchParams.toString()}` : '';
  const releases = await fetchJson<HomeReleaseApi[]>(`/releases${suffix}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });

  return releases.map(mapHomeRelease);
}

export function getDjTrackAnalyses(cookie: string) {
  return fetchJson<DjTrackAnalysis[]>('/audio/dj-analysis', { headers: { cookie }, cache: 'no-store' });
}

export async function getReleaseStyles(cookieHeader?: string) {
  return fetchJson<Array<{ name: string; count: number }>>('/releases/styles', {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getRelease(id: string, cookieHeader?: string) {
  return fetchJson<Release>(`/releases/${id}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getReleaseTimelineComments(releaseId: string, cookieHeader?: string) {
  return fetchJson<TimelineComment[]>(`/releases/${releaseId}/comments`, {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getCollectionPlaybackQueue() {
  return fetchJson<PlayerTrack[]>('/releases/library-queue');
}

export async function createReleaseTimelineComment(
  releaseId: string,
  input: { second: number; text: string },
) {
  const response = await fetch(`${API_URL}/releases/${releaseId}/comments`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Comment creation failed'));
  }

  return parseJsonResponse<TimelineComment>(response);
}

export async function updateReleaseTimelineComment(
  releaseId: string,
  commentId: string,
  input: { text: string },
) {
  const response = await fetch(`${API_URL}/releases/${releaseId}/comments/${commentId}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Comment update failed'));
  }

  return parseJsonResponse<TimelineComment>(response);
}

export async function deleteReleaseTimelineComment(releaseId: string, commentId: string) {
  const response = await fetch(`${API_URL}/releases/${releaseId}/comments/${commentId}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Comment delete failed'));
  }

  return parseJsonResponse<{ deleted: boolean }>(response);
}

export async function setTimelineCommentLike(releaseId: string, commentId: string, liked: boolean) {
  const response = await fetch(`${API_URL}/releases/${releaseId}/comments/${commentId}/like`, {
    method: liked ? 'POST' : 'DELETE', credentials: 'include',
  });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Unable to update comment like'));
  return parseJsonResponse<{likeCount: number; likedByMe: boolean}>(response);
}

export async function getSearchSuggestions(search: string) {
  const params = new URLSearchParams();
  params.set('search', search);

  return fetchJson<SearchSuggestion[]>(`/releases/suggestions?${params.toString()}`);
}

export async function refreshPlayerTrack(trackId: string) {
  return fetchJson<PlayerTrack>(`/tracks/${trackId}/player`);
}

export async function getPlaylists(cookieHeader?: string) {
  return fetchJson<Playlist[]>('/playlists', {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getPlaylistCount() {
  const result = await fetchJson<{ count: number }>('/playlists/count');
  return result.count;
}

export async function getPlaylistSummaries(cookieHeader?: string) {
  return fetchJson<PlaylistSummary[]>('/playlists/summary', {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getPlaylist(playlistId: string, cookieHeader?: string) {
  return fetchJson<Playlist>(`/playlists/${playlistId}`, {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getUsers(cookieHeader?: string) {
  return fetchJson<UserProfile[]>('/users', {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export type PasswordChangePolicy = { admin: boolean; inviteRequired: boolean; inviteConfigured: boolean; twoFactorRequired: boolean; twoFactorEnabled: boolean };

export function getPasswordChangePolicy(cookieHeader?: string) {
  return fetchJson<PasswordChangePolicy>('/auth/password-policy', { headers: cookieHeader ? { cookie: cookieHeader } : undefined });
}

export async function updateProfile(input: { displayName?: string }) {
  const response = await fetch(`${API_URL}/auth/profile`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not update profile'));
  return parseJsonResponse<AuthUser>(response);
}

export async function changeProfilePassword(input: { currentPassword: string; newPassword: string; code?: string; inviteCode?: string }) {
  const response = await fetch(`${API_URL}/auth/password`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not change password'));
  return parseJsonResponse<{ success: boolean }>(response);
}

export async function getCurrentUser(cookieHeader?: string) {
  return fetchJson<AuthUser | null>('/auth/me', {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getProfileStats(cookieHeader?: string) {
  return fetchJson<ProfileStats>('/auth/stats', {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getAuthSettings(cookieHeader?: string) {
  return fetchJson<AuthSettings>('/auth/settings', {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getHomeReleaseDetails(id: string) {
  const release = await fetchJson<HomeReleaseApi>(`/releases/${encodeURIComponent(id)}`);
  return { ...mapHomeRelease(release), tracksLoaded: true };
}

export async function getSiteSettings() {
  const settings = await fetchJson<SiteSettings>('/auth/site-settings');
  // Keep compatibility with stored settings from before the classic UI retired.
  return { ...settings, siteDesign: 'shelf' as const };
}

export async function updateAuthSettings(input: Partial<AuthSettings>) {
  return fetchJson<AuthSettings>('/auth/settings', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });
}

export async function getFavorites(cookieHeader?: string) {
  return fetchJson<string[]>('/favorites', {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function getFavoriteTracks(cookieHeader?: string) {
  return fetchJson<Array<Track & { release: Release }>>('/favorites/tracks', {
    headers: cookieHeader ? { cookie: cookieHeader } : undefined,
  });
}

export async function postDiscogsSync() {
  const response = await fetch(`${API_URL}/discogs/sync`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Failed to sync Discogs'));
  }

  return parseJsonResponse(response);
}

export async function postAudioWaveformBackfill() {
  const response = await fetch(`${API_URL}/audio/backfill-durations`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });

  if (!response.ok) {
    throw new Error('Failed to backfill audio waveform');
  }

  return parseJsonResponse<{
    processed: number;
    updated: number;
    waveformUpdated: number;
    skipped: number;
    failed: number;
  }>(response);
}

export async function startAudioWaveformBackfill() {
  const response = await fetch(`${API_URL}/audio/backfill-durations/start`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });

  if (!response.ok) {
    throw new Error('Failed to start audio waveform backfill');
  }

  return parseJsonResponse<AudioBackfillStatus>(response);
}

export async function getAudioWaveformBackfillStatus() {
  return fetchJson<AudioBackfillStatus>('/audio/backfill-durations/status');
}

export async function startAudioNormalizeBackfill() {
  const response = await fetch(`${API_URL}/audio/normalize/start`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
  });

  if (!response.ok) {
    throw new Error('Failed to start audio normalization');
  }

  return parseJsonResponse<AudioNormalizeStatus>(response);
}

export async function getAudioNormalizeBackfillStatus() {
  return fetchJson<AudioNormalizeStatus>('/audio/normalize/status');
}

export async function createPlaylist(input: { name: string; description?: string; trackIds?: string[] }) {
  const response = await fetch(`${API_URL}/playlists`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new Error('Failed to create playlist');
  }

  const playlist = await parseJsonResponse<Playlist>(response);
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('vinyl:playlists-changed'));
  return playlist;
}

export async function addTrackToPlaylist(playlistId: string, trackId: string) {
  const response = await fetch(`${API_URL}/playlists/${playlistId}/items`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ trackId }),
  });

  if (!response.ok) {
    throw new Error('Failed to add track to playlist');
  }

  return parseJsonResponse<Playlist>(response);
}

export async function removeTrackFromPlaylist(playlistId: string, trackId: string) {
  const response = await fetch(`${API_URL}/playlists/${playlistId}/items/${trackId}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Failed to remove track from playlist');
  }

  return parseJsonResponse<Playlist>(response);
}

export async function updatePlaylist(playlistId: string, input: { name?: string; description?: string }) {
  const response = await fetch(`${API_URL}/playlists/${playlistId}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new Error('Failed to update playlist');
  }

  return parseJsonResponse<Playlist>(response);
}

export async function reorderPlaylist(playlistId: string, trackIds: string[]) {
  const response = await fetch(`${API_URL}/playlists/${playlistId}/reorder`, {
    method: 'PUT',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ trackIds }),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Playlist reorder failed'));
  }

  return parseJsonResponse<Playlist>(response);
}

export async function reorderPlaylists(playlistIds: string[]) {
  const response = await fetch(`${API_URL}/playlists/reorder`, {
    method: 'PUT',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ playlistIds }),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Playlist order update failed'));
  }

  return parseJsonResponse<PlaylistSummary[]>(response);
}

export type TrackSourceMatch = { id: string; title: string; url: string; duration?: number | null; score: number };

export async function findTrackSources(trackId: string, source: 'youtube' | 'bandcamp', signal: AbortSignal) {
  const response = await fetch(`${API_URL}/audio/tracks/${encodeURIComponent(trackId)}/source-search/${source}`, {
    method: 'POST', credentials: 'include', signal,
  });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Search failed'));
  return parseJsonResponse<TrackSourceMatch[]>(response);
}

export async function importTrackSource(trackId: string, matchId: string) {
  const base = `${API_URL}/audio/tracks/${encodeURIComponent(trackId)}/source-import`;
  const response = await fetch(`${base}/${encodeURIComponent(matchId)}`, {
    method: 'POST', credentials: 'include',
  });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Audio import failed'));
  const { id } = await parseJsonResponse<{ id: string }>(response);
  const stopAt = Date.now() + 240_000;
  while (Date.now() < stopAt) {
    await new Promise(resolve => setTimeout(resolve, 1500));
    const progress = await fetch(`${base}/${encodeURIComponent(id)}`, { credentials: 'include', cache: 'no-store' });
    if (!progress.ok) throw new Error(await getResponseErrorMessage(progress, 'Audio import status unavailable'));
    const job = await parseJsonResponse<{ status: 'running' | 'done' | 'failed'; error?: string }>(progress);
    if (job.status === 'done') return;
    if (job.status === 'failed') throw new Error(job.error || 'Audio import failed');
  }
  throw new Error('Загрузка ещё выполняется. Обновите страницу, чтобы проверить результат.');
}

export async function uploadTrackAudio(trackId: string, file: File, onProgress?: (percent: number) => void) {
  const payload = new FormData();
  payload.append('file', file);
  payload.append('trackId', trackId);

  if (onProgress) {
    return new Promise<{ id: string }>((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open('POST', `${API_URL}/audio/upload`);
      request.withCredentials = true;
      request.timeout = 900_000;
      request.upload.onprogress = event => {
        if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100));
      };
      request.upload.onload = () => onProgress(100);
      request.onerror = () => reject(new Error('Network error during upload'));
      request.ontimeout = () => reject(new Error('Upload timed out'));
      request.onabort = () => reject(new Error('Upload cancelled'));
      request.onload = () => {
        try {
          const result = JSON.parse(request.responseText);
          if (request.status < 200 || request.status >= 300) throw new Error(result.message || 'File upload failed');
          resolve(result);
        } catch (error) { reject(error); }
      };
      request.send(payload);
    });
  }

  const response = await fetch(`${API_URL}/audio/upload`, {
    method: 'POST',
    credentials: 'include',
    body: payload,
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'File upload failed'));
  }

  return parseJsonResponse<{ id: string }>(response);
}

export async function createManualRelease(payload: FormData, onProgress?: (percent: number | null) => void) {
  if (onProgress) return uploadFormData<Release>(`${API_URL}/releases/manual`, payload, onProgress);
  const response = await fetch(`${API_URL}/releases/manual`, {
    method: 'POST',
    credentials: 'include',
    body: payload,
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Manual release creation failed'));
  }

  return parseJsonResponse<Release>(response);
}

export async function deleteRelease(releaseId: string) {
  const response = await fetch(`${API_URL}/releases/${releaseId}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Release delete failed'));
  }

  return parseJsonResponse<{ deleted: boolean }>(response);
}

export async function uploadReleaseCover(releaseId: string, file: File) {
  const payload = new FormData();
  payload.append('file', file);

  const response = await fetch(`${API_URL}/releases/${releaseId}/cover`, {
    method: 'POST',
    credentials: 'include',
    body: payload,
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Cover upload failed'));
  }

  return parseJsonResponse<Release>(response);
}

export async function uploadReleaseBackCover(releaseId: string, file: File, side: 'back' | 'front2' | 'back2' = 'back') {
  const payload = new FormData();
  payload.append('file', file);

  const response = await fetch(`${API_URL}/releases/${releaseId}/back-cover${side === 'back' ? '' : `?side=${side}`}`, {
    method: 'POST',
    credentials: 'include',
    body: payload,
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Back cover upload failed'));
  }

  return parseJsonResponse<Release>(response);
}

export async function selectReleaseCover(releaseId: string, imageId: string, side: 'front' | 'back' | 'front2' | 'back2') {
  const response = await fetch(`${API_URL}/releases/${encodeURIComponent(releaseId)}/cover-selection`, {
    method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageId, side }),
  });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not select cover'));
  return parseJsonResponse<Release>(response);
}

export async function deleteReleaseGalleryImage(releaseId: string, imageId: string, detach = false) {
  const response = await fetch(`${API_URL}/releases/${encodeURIComponent(releaseId)}/images/${encodeURIComponent(imageId)}${detach ? '?detach=true' : ''}`, {
    method: 'DELETE', credentials: 'include',
  });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not delete image'));
  return parseJsonResponse<Release>(response);
}

export async function saveReleaseGalleryImage(releaseId: string, file: File, imageId?: string) {
  const body = new FormData(); body.append('file', file);
  const response = await fetch(`${API_URL}/releases/${encodeURIComponent(releaseId)}/images${imageId ? `/${encodeURIComponent(imageId)}` : ''}`, {
    method: imageId ? 'PATCH' : 'POST', credentials: 'include', body,
  });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not save image'));
  return parseJsonResponse<Release>(response);
}

export async function copyReleaseGalleryImage(releaseId: string, imageId: string) {
  const response = await fetch(`${API_URL}/releases/${encodeURIComponent(releaseId)}/images/${encodeURIComponent(imageId)}/copy`, { method: 'POST', credentials: 'include' });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not copy image'));
  return parseJsonResponse<Release>(response);
}

export async function getReleaseGalleryImageFile(releaseId: string, imageId: string) {
  const response = await fetch(`${API_URL}/releases/${encodeURIComponent(releaseId)}/images/${encodeURIComponent(imageId)}/file`, { credentials: 'include', cache: 'no-store' });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not load image'));
  const blob = await response.blob();
  return new File([blob], 'cover.jpg', { type: blob.type });
}

export async function removeReleaseCover(releaseId: string) {
  const response = await fetch(`${API_URL}/releases/${encodeURIComponent(releaseId)}/cover`, {
    method: 'DELETE', credentials: 'include',
  });
  if (!response.ok) throw new Error(await getResponseErrorMessage(response, 'Could not hide front cover'));
  return parseJsonResponse<{ success: boolean }>(response);
}

export async function removeReleaseBackCover(releaseId: string, side: 'back' | 'front2' | 'back2' = 'back') {
  const response = await fetch(`${API_URL}/releases/${releaseId}/back-cover${side === 'back' ? '' : `?side=${side}`}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Back cover removal failed'));
  }

  return parseJsonResponse<{ success: boolean }>(response);
}

export async function updateReleaseStyles(releaseId: string, styles: string[]) {
  const response = await fetch(`${API_URL}/releases/${releaseId}/styles`, {
    method: 'PATCH',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ styles }),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Release styles update failed'));
  }

  return parseJsonResponse<Release>(response);
}

export async function updateReleaseMetadata(
  releaseId: string,
  input: { artist?: string; title?: string; year?: number | null; labels?: string[] },
) {
  const response = await fetch(`${API_URL}/releases/${releaseId}/metadata`, {
    method: 'PATCH',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Release metadata update failed'));
  }

  return parseJsonResponse<Release>(response);
}

export async function updateTrackMetadata(
  trackId: string,
  input: { position?: string; bpm?: number | null; key?: string | null; title?: string; artists?: string[] },
) {
  const response = await fetch(`${API_URL}/releases/tracks/${trackId}/metadata`, {
    method: 'PATCH',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Track metadata update failed'));
  }

  return parseJsonResponse<Release['tracks'][number]>(response);
}

export async function createReleaseTrack(
  releaseId: string,
  input: { position?: string; title: string; artist?: string },
) {
  const response = await fetch(`${API_URL}/releases/${releaseId}/tracks`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Track creation failed'));
  }

  return parseJsonResponse<Release['tracks'][number]>(response);
}

export async function deleteReleaseTrack(trackId: string) {
  const response = await fetch(`${API_URL}/releases/tracks/${trackId}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response, 'Track delete failed'));
  }

  return parseJsonResponse<{ deleted: boolean }>(response);
}

export async function deleteTrackAudio(audioId: string) {
  const response = await fetch(`${API_URL}/audio/${audioId}`, {
    method: 'DELETE',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('File delete failed');
  }

  return parseJsonResponse<{ deleted: boolean }>(response);
}

export async function registerUser(input: {
  email: string;
  password: string;
  displayName: string;
  inviteCode?: string;
  privacyConsent: boolean;
}) {
  const response = await fetch(`${API_URL}/auth/register`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new Error('Registration failed');
  }

  return parseJsonResponse<AuthUser>(response);
}

export async function loginUser(input: { email: string; password: string; code?: string }) {
  const response = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(typeof error?.code === 'string' ? error.code : 'Login failed');
  }

  return parseJsonResponse<AuthUser>(response);
}

export async function twoFactorRequest<T>(action: 'status' | 'setup' | 'confirm' | 'disable' | 'recovery', input?: { password: string; code?: string }) {
  const response = await fetch(`${API_URL}/auth/2fa/${action}`, {
    method: input ? 'POST' : 'GET', credentials: 'include', cache: 'no-store',
    headers: input ? { 'Content-Type': 'application/json' } : undefined,
    body: input ? JSON.stringify(input) : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(typeof error?.code === 'string' ? error.code : response.status === 429 ? 'TWO_FACTOR_LOCKED' : 'TWO_FACTOR_FAILED');
  }
  return parseJsonResponse<T>(response);
}

export async function logoutUser() {
  const response = await fetch(`${API_URL}/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  });

  if (!response.ok) {
    throw new Error('Logout failed');
  }

  return parseJsonResponse<{ ok: true }>(response);
}

export async function uploadAvatar(file: File) {
  const payload = new FormData();
  payload.append('file', file);

  const response = await fetch(`${API_URL}/auth/avatar`, {
    method: 'POST',
    credentials: 'include',
    body: payload,
  });

  if (!response.ok) {
    throw new Error('Avatar upload failed');
  }

  return parseJsonResponse<AuthUser>(response);
}

export class FavoriteUpdateError extends Error {
  constructor(public readonly status: number) {
    super('Favorite update failed');
    this.name = 'FavoriteUpdateError';
  }
}

export async function toggleFavoriteTrack(trackId: string) {
  const response = await fetch(`${API_URL}/favorites`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ trackId }),
  });

  if (!response.ok) {
    throw new FavoriteUpdateError(response.status);
  }

  return parseJsonResponse<{ active: boolean }>(response);
}
