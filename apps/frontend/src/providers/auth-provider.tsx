'use client';

import Link from 'next/link';
import { createContext, useContext, useMemo, useState } from 'react';
import { getBrowserSiteLang } from '../lib/language';
import { AuthUser } from '../types';

type AuthContextValue = {
  user: AuthUser | null;
  setUser: (user: AuthUser | null) => void;
  canDownloadTracks: boolean;
  allowGuestDj: boolean;
  requireAuth: (forcePrompt?: boolean) => boolean;
  requirePlayback: (isPublicMix?: boolean, isOriginal?: boolean) => boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  initialUser,
  playbackRequiresRegistration = true,
  allowGuestMixPlayback = false,
  adminTrackDownloadsEnabled = false,
  allowGuestDj = false,
}: {
  children: React.ReactNode;
  initialUser: AuthUser | null;
  playbackRequiresRegistration?: boolean;
  allowGuestMixPlayback?: boolean;
  adminTrackDownloadsEnabled?: boolean;
  allowGuestDj?: boolean;
}) {
  const lang = getBrowserSiteLang();
  const [user, setUser] = useState<AuthUser | null>(initialUser);
  const [isPromptOpen, setIsPromptOpen] = useState(false);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      setUser,
      canDownloadTracks: user?.role === 'ADMIN' && adminTrackDownloadsEnabled,
      allowGuestDj,
      requirePlayback: (isPublicMix = false, isOriginal = false) => {
        if (user || isOriginal || (isPublicMix ? allowGuestMixPlayback : !playbackRequiresRegistration)) return true;
        setIsPromptOpen(true);
        return false;
      },
      requireAuth: (forcePrompt = false) => {
        if (user && !forcePrompt) {
          return true;
        }

        setIsPromptOpen(true);
        return false;
      },
    }),
    [user, playbackRequiresRegistration, allowGuestMixPlayback, adminTrackDownloadsEnabled, allowGuestDj],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {isPromptOpen ? (
        <div className="auth-overlay" role="dialog" aria-modal="true" onClick={() => setIsPromptOpen(false)}>
          <div className="auth-prompt release-panel" onClick={(event) => event.stopPropagation()}>
            <p className="muted">
              {lang === 'ru'
                ? 'Для этого действия нужно войти в аккаунт.'
                : 'Sign in to continue.'}
            </p>
            <h2>{lang === 'ru' ? 'Войти или создать аккаунт' : 'Sign in or create an account'}</h2>
            <p className="muted">
              {lang === 'ru'
                ? allowGuestMixPlayback ? 'Миксы можно слушать без регистрации. Для закрытых записей, плейлистов и избранного нужно войти.' : 'Коллекцию можно смотреть свободно. Для закрытых записей, плейлистов и избранного нужно войти.'
                : allowGuestMixPlayback ? 'Mixes are available without an account. Sign in for restricted recordings, playlists and favorites.' : 'Browse the collection freely. Sign in for restricted recordings, playlists and favorites.'}
            </p>
            <div className="auth-prompt__actions">
              <Link href="/profile?mode=login" className="auth-prompt__button" onClick={() => setIsPromptOpen(false)}>
                {lang === 'ru' ? 'Войти' : 'Sign in'}
              </Link>
              <Link
                href="/profile?mode=register"
                className="auth-prompt__button"
                onClick={() => setIsPromptOpen(false)}
              >
                {lang === 'ru' ? 'Регистрация' : 'Register'}
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
}
