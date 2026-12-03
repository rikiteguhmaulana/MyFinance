import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase/client';
import { familyService } from '@/services/family.service';
import { useAuth } from '@/contexts/AuthContext';
import { useFamily } from '@/contexts/FamilyContext';
import { PENDING_INVITE_STORAGE_KEY } from '@/pages/invitations/AcceptInvite';
import { AlertCircle, Loader2 } from 'lucide-react';

export const AuthCallback: React.FC = () => {
  const navigate = useNavigate();
  const { signOut, refreshProfile } = useAuth();
  const { refreshFamilies } = useFamily();
  const [statusText, setStatusText] = useState('Memverifikasi autentikasi...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emailMismatchState, setEmailMismatchState] = useState<{
    signedInEmail: string;
    inviteToken: string;
  } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const hasRunRef = useRef(false);

  useEffect(() => {
    if (hasRunRef.current) return;
    hasRunRef.current = true;

    const handleAuthCallback = async () => {
      try {
        const queryParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));

        // 1. Cek apakah ada error OAuth dari Google/Supabase di URL
        const oauthError =
          queryParams.get('error_description') ||
          queryParams.get('error') ||
          hashParams.get('error_description') ||
          hashParams.get('error');

        if (oauthError) {
          throw new Error(oauthError);
        }

        // 2. Tukar kode PKCE secara eksplisit jika ada ?code=...
        const code = queryParams.get('code');
        const accessToken = hashParams.get('access_token');
        const refreshToken = hashParams.get('refresh_token');

        let { data: { session } } = await supabase.auth.getSession();

        if (!session && code) {
          setStatusText('Menyelesaikan verifikasi PKCE...');
          const { data, error } = await supabase.auth.exchangeCodeForSession(code);
          if (error) throw error;
          session = data.session;
        } else if (!session && accessToken && refreshToken) {
          const { data, error } = await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
          if (error) throw error;
          session = data.session;
        }

        if (!session) {
          throw new Error('Sesi login tidak ditemukan. Silakan ulangi login dari halaman Login.');
        }

        // Bersihkan query ?code=... dari URL agar tidak dipakai ulang saat refresh
        const inviteToken = hashParams.get('invitation_token') || sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
        window.history.replaceState({}, document.title, window.location.pathname);

        // 3. Jalankan onboarding keluarga atau klaim undangan
        if (inviteToken) {
          setStatusText('Menerima undangan Ruang Keluarga...');
          sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
          try {
            const inviteRes = await familyService.acceptInvitationByToken(inviteToken);
            if (inviteRes.status === 'INVITATION_EXPIRED') {
              throw new Error('Undangan ini sudah kedaluwarsa. Minta Owner/Admin mengirim tautan baru.');
            }
          } catch (inviteErr: any) {
            const rawMsg = inviteErr?.message || '';
            if (rawMsg.includes('EMAIL_MISMATCH')) {
              setEmailMismatchState({
                signedInEmail: session.user.email || 'akun ini',
                inviteToken,
              });
              setErrorMsg(
                `Undangan ini dibuat untuk alamat email yang berbeda, sedangkan Anda baru saja masuk menggunakan email ${session.user.email || 'lain'}.`
              );
              return;
            }
            throw inviteErr;
          }
        } else {
          setStatusText('Menyiapkan ruang keuangan Anda...');
          await familyService.bootstrapUserFamily();
        }

        await refreshProfile();
        await refreshFamilies();

        navigate('/', { replace: true });
      } catch (err: any) {
        console.error('Callback error:', err);
        setErrorMsg(err?.message || 'Terjadi kesalahan saat memproses login.');
      }
    };

    handleAuthCallback();
  }, [navigate, refreshProfile, refreshFamilies]);

  const handleContinueCurrentAccount = async () => {
    setActionBusy(true);
    try {
      sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
      await familyService.bootstrapUserFamily();
      await refreshProfile();
      await refreshFamilies();
      navigate('/', { replace: true });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal melanjutkan ke Dashboard.');
      setActionBusy(false);
    }
  };

  const handleSwitchAccountForInvite = async () => {
    setActionBusy(true);
    try {
      // Simpan kembali token undangan agar otomatis diklaim setelah masuk dengan email yang tepat
      if (emailMismatchState?.inviteToken) {
        sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, emailMismatchState.inviteToken);
      }
      await signOut();
      navigate('/login', { replace: true });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal keluar akun.');
      setActionBusy(false);
    }
  };

  if (errorMsg) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#070C16] text-slate-100 p-4">
        <div className="w-full max-w-md bg-[#0F192B] rounded-2xl shadow-2xl border border-slate-700/60 p-6 space-y-5">
          <div className="flex items-start gap-3 text-rose-400">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold text-white">
                {emailMismatchState ? 'Email Tidak Sesuai Undangan' : 'Login Gagal Diproses'}
              </h2>
              <p className="text-sm text-rose-300 mt-1 break-words">{errorMsg}</p>
            </div>
          </div>

          {emailMismatchState ? (
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleSwitchAccountForInvite}
                className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm rounded-xl transition-colors disabled:opacity-50"
              >
                {actionBusy ? 'Memproses...' : 'Keluar & Masuk dengan Email yang Diundang'}
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleContinueCurrentAccount}
                className="w-full py-2.5 px-4 border border-slate-700 hover:bg-slate-800/80 text-slate-200 font-medium text-sm rounded-xl transition-colors disabled:opacity-50"
              >
                Abaikan Undangan &amp; Masuk ke Akun {emailMismatchState.signedInEmail}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/login', { replace: true })}
              className="w-full py-2.5 px-4 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm rounded-xl transition-colors"
            >
              Kembali ke Halaman Login
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#070C16] text-slate-100 p-4">
      <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-slate-950 font-extrabold text-xl shadow-lg shadow-emerald-500/20 mb-4">
        M
      </div>
      <div className="flex items-center gap-2 text-sm text-slate-300 font-medium">
        <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
        <span>{statusText}</span>
      </div>
    </div>
  );
};
