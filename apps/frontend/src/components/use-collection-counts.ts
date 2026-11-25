'use client';
import { useEffect, useState } from 'react';
import { getLibraryReleasesFeed, getPlaylistCount } from '../lib/api';
import { useAuth } from '../providers/auth-provider';
import { useFavorites } from '../providers/favorites-provider';

type LibraryCounts = { userId: string | null; mixes: number | null; releases: number | null; originals: number | null };
let recentLibraryCounts: LibraryCounts | null = null;
let recentPlaylistCount: { userId: string; value: number } | null = null;

export function useCollectionCounts() {
  const {user} = useAuth();
  const {favoriteTrackIds} = useFavorites();
  const userId = user?.id || null;
  // Seed another archive route from the same user's counts while it revalidates.
  const [playlistCount,setPlaylistCount] = useState(() => recentPlaylistCount?.userId === userId ? recentPlaylistCount : null);
  const [libraryCounts,setLibraryCounts] = useState(() => recentLibraryCounts?.userId === userId ? recentLibraryCounts : null);
  useEffect(() => {
    if (!userId) {setPlaylistCount(null);return;}
    let cancelled = false;
    let request = 0;
    const refresh = () => {
      const version = ++request;
      void getPlaylistCount().then(value => {
        if (!cancelled && version === request) {
          recentPlaylistCount = {userId,value};
          setPlaylistCount(recentPlaylistCount);
        }
      }).catch(() => {
        // A failed refresh must not erase an already known count.
      });
    };
    refresh();
    window.addEventListener('vinyl:playlists-changed',refresh);
    return () => {cancelled=true;window.removeEventListener('vinyl:playlists-changed',refresh);};
  },[userId]);
  useEffect(() => {
    let cancelled=false;
    Promise.allSettled([
      getLibraryReleasesFeed(new URLSearchParams({isMix:'true',limit:'1',offset:'0'})),
      getLibraryReleasesFeed(new URLSearchParams({isMix:'false',limit:'1',offset:'0'})),
      getLibraryReleasesFeed(new URLSearchParams({isOriginal:'true',limit:'1',offset:'0'})),
    ]).then(([mixFeed, releaseFeed, originalsFeed]) => {
      if (cancelled) return;
      const prior = recentLibraryCounts?.userId === userId ? recentLibraryCounts : null;
      recentLibraryCounts = {
        userId,
        mixes: mixFeed.status === 'fulfilled' ? (mixFeed.value.collectionTotal ?? mixFeed.value.total) : prior?.mixes ?? null,
        releases: releaseFeed.status === 'fulfilled' ? (releaseFeed.value.collectionTotal ?? releaseFeed.value.total) : prior?.releases ?? null,
        originals: originalsFeed.status === 'fulfilled' ? (originalsFeed.value.collectionTotal ?? originalsFeed.value.total) : prior?.originals ?? null,
      };
      setLibraryCounts(recentLibraryCounts);
    });
    return () => {cancelled=true;};
  },[userId]);
  const count = userId ? (playlistCount?.userId === userId ? playlistCount.value : null) : 0;
  const counts = libraryCounts?.userId === userId ? libraryCounts : null;
  return {releases:counts?.releases ?? '—',playlists:count ?? '—',mixes:counts?.mixes ?? '—',originals:counts?.originals ?? '—',favorites:favoriteTrackIds.length};
}
