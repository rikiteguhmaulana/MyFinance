import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useFamily } from '@/contexts/FamilyContext';
import { familyService } from '@/services/family.service';
import { AlertCircle, CheckCircle2, Loader2, Mail, Users } from 'lucide-react';

export const PENDING_INVITE_STORAGE_KEY = 'myfinance_pending_invite_token';

export const AcceptInvite: React.FC = () => {
  const navigate = useNavigate();
  const { user, loading: authLoading, signOut, refreshProfile } = useAuth();
  const { refreshFamilies } = useFamily();

  const [token, setToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, '');
    const hashParams = new URLSearchParams(hash);
    const fromHash = hashParams.get('invitation_token');

    if (fromHash) {
      sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, fromHash);
      setToken(fromHash);
      // Hapus raw token dari URL hash agar tidak tersimpan di riwayat browser
      window.history.replaceState({}, document.title, window.location.pathname);
    } else {
      const stored = sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
      if (stored) {
        setToken(stored);
      }
    }
  }, []);

  const handleAccept = async () => {
    if (!token) return;
    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await familyService.acceptInvitationByToken(token);
      sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);

      if (res.status === 'INVITATION_EXPIRED') {
        setErrorMsg('Undangan ini sudah kedaluwarsa (melewati batas 7 hari). Minta Owner/Admin untuk mengirim ulang tautan baru.');
        return;
      }

      setSuccessMsg('Berhasil bergabung ke keluarga! Mengalihkan ke Dashboard...');
      await refreshProfile();
      await refreshFamilies();
      setTimeout(() => navigate('/', { replace: true }), 1000);
    } catch (err: any) {
      const raw = err?.message || '';
      if (raw.includes('EMAIL_MISMATCH')) {
        setErrorMsg(
          `Email akun Anda (${user?.email || '-'}) tidak sama dengan email tujuan undangan. Klik "Keluar & Ganti Akun" di bawah untuk masuk dengan email yang diundang.`
        );
      } else {
        setErrorMsg(raw || 'Gagal menerima undangan. Pastikan email akun Anda sesuai dengan email undangan.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSwitchAccount = async () => {
    setSubmitting(true);
    try {
      if (token) {
        sessionStorage.setItem(PENDING_INVITE_STORAGE_KEY, token);
      }
      await signOut();
      navigate('/login', { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground p-4">
        <Loader2 className="h-8 w-8 animate-spin text-primary mb-3" />
        <p className="text-sm text-muted-foreground">Memeriksa sesi akun...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-4">
      <div className="w-full max-w-md rounded-xl border border-border bg-card shadow-lg p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-primary/10 text-primary shrink-0">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold">Undangan Keluarga MyFinance</h1>
            <p className="text-xs text-muted-foreground">
              Tautan undangan sekali pakai &amp; terikat alamat email
            </p>
          </div>
        </div>

        {!token && !successMsg && (
          <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-sm text-destructive flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>Token undangan tidak ditemukan di tautan. Periksa kembali tautan yang Anda terima.</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-sm text-destructive flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-600 dark:text-emerald-400 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {token && !user && (
          <div className="space-y-3">
            <div className="p-3 rounded-lg bg-muted/50 text-xs text-muted-foreground flex items-start gap-2">
              <Mail className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
              <span>
                Silakan masuk terlebih dahulu dengan akun yang alamat emailnya sesuai dengan undangan ini. Token Anda sudah disimpan sementara untuk proses klaim otomatis setelah login.
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="w-full py-2.5 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 transition-opacity"
            >
              Masuk untuk Menerima Undangan
            </button>
            <button
              type="button"
              onClick={() => navigate('/register')}
              className="w-full py-2.5 px-4 rounded-lg border border-border bg-background hover:bg-muted text-sm font-medium transition-colors"
            >
              Belum Punya Akun? Daftar Sekarang
            </button>
          </div>
        )}

        {token && user && !successMsg && (
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-muted/40 border border-border text-xs space-y-1">
              <p className="text-muted-foreground">Masuk sebagai:</p>
              <p className="font-semibold text-foreground">{user.email}</p>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={handleAccept}
              className="w-full py-2.5 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {submitting ? 'Memproses Undangan...' : 'Terima & Bergabung ke Keluarga'}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSwitchAccount}
              className="w-full py-2 px-4 rounded-lg border border-border text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
            >
              Keluar &amp; Ganti Akun Email Lain
            </button>
            <button
              type="button"
              onClick={() => {
                sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
                navigate('/');
              }}
              className="w-full py-2 px-4 rounded-lg border border-border text-xs font-medium text-muted-foreground hover:bg-muted"
            >
              Batal &amp; Ke Dashboard
            </button>
          </div>
        )}

        {!token && (
          <button
            type="button"
            onClick={() => navigate(user ? '/' : '/login', { replace: true })}
            className="w-full py-2.5 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium"
          >
            {user ? 'Kembali ke Dashboard' : 'Ke Halaman Login'}
          </button>
        )}
      </div>
    </div>
  );
};
