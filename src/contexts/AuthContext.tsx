import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase/client';
import { buildAppUrl } from '@/lib/utils';
import { useTheme, type Theme } from '@/app/providers/ThemeProvider';
import type { Database } from '@/types/database.types';

type Profile = Database['public']['Tables']['profiles']['Row'];
type UserSettings = Database['public']['Tables']['user_settings']['Row'];

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  settings: UserSettings | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (fullName: string, avatarUrl: string | null) => Promise<void>;
  updateThemePreference: (theme: Theme) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setTheme } = useTheme();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const fetchUserData = useCallback(async (userId: string) => {
    try {
      const [profileRes, settingsRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', userId).single(),
        supabase.from('user_settings').select('*').eq('user_id', userId).single(),
      ]);

      if (profileRes.data) setProfile(profileRes.data);
      if (settingsRes.data) {
        setSettings(settingsRes.data);
        if (['light', 'dark', 'system'].includes(settingsRes.data.theme)) {
          setTheme(settingsRes.data.theme as Theme);
        }
      }
    } catch (err) {
      console.error('Failed to fetch profile/settings:', err);
    }
  }, [setTheme]);

  useEffect(() => {
    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (!mounted) return;
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          fetchUserData(session.user.id).finally(() => {
            if (mounted) setLoading(false);
          });
        } else {
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) setLoading(false);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchUserData(session.user.id).finally(() => {
          if (mounted) setLoading(false);
        });
      } else {
        setProfile(null);
        setSettings(null);
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchUserData]);

  const signInWithGoogle = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: buildAppUrl('auth/callback'),
        queryParams: {
          prompt: 'select_account',
        },
      },
    });
    if (error) throw error;
  };

  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setProfile(null);
    setSettings(null);
    setSession(null);
    setUser(null);
  };

  const refreshProfile = useCallback(async () => {
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (currentUser) {
      await fetchUserData(currentUser.id);
    }
  }, [fetchUserData]);

  const updateProfile = async (fullName: string, avatarUrl: string | null) => {
    if (!user) throw new Error('Pengguna belum login.');

    const cleanName = fullName.trim();
    if (cleanName.length < 1 || cleanName.length > 100) {
      throw new Error('Nama lengkap harus antara 1 sampai 100 karakter.');
    }

    const cleanAvatar = avatarUrl && avatarUrl.trim().length > 0 ? avatarUrl.trim() : null;
    if (cleanAvatar && !/^https?:\/\/.+/.test(cleanAvatar)) {
      throw new Error('URL avatar harus diawali dengan http:// atau https://');
    }

    // Hanya memperbarui kolom full_name & avatar_url sesuai PostgreSQL column-level GRANT
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: cleanName,
        avatar_url: cleanAvatar,
      })
      .eq('id', user.id);

    if (error) throw error;
    await fetchUserData(user.id);
  };

  const updateThemePreference = async (nextTheme: Theme) => {
    setTheme(nextTheme);
    if (!user) return;

    // Hanya memperbarui kolom theme sesuai PostgreSQL column-level GRANT
    const { error } = await supabase
      .from('user_settings')
      .update({ theme: nextTheme })
      .eq('user_id', user.id);

    if (error) {
      console.error('Failed to persist theme preference:', error);
    } else {
      setSettings((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        settings,
        loading,
        signInWithGoogle,
        signOut,
        refreshProfile,
        updateProfile,
        updateThemePreference,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
