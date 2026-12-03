import React, { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '@/lib/supabase/client'
import { buildAppUrl } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import { PENDING_INVITE_STORAGE_KEY } from '@/pages/invitations/AcceptInvite'
import {
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  Loader2,
  ArrowLeft,
  ArrowRight,
  KeyRound,
} from 'lucide-react'

export type AuthMode = 'login' | 'register'

const REMEMBERED_EMAIL_KEY = 'myfinance_remembered_email'

interface AuthCardProps {
  initialMode: AuthMode
}

function mapSupabaseAuthError(message?: string): string {
  if (!message) return 'Terjadi kesalahan autentikasi. Silakan coba lagi.'
  const lower = message.toLowerCase()
  if (lower.includes('invalid login credentials')) {
    return 'Email atau password yang Anda masukkan tidak sesuai.'
  }
  if (lower.includes('email not confirmed')) {
    return 'Email Anda belum diverifikasi. Silakan cek kotak masuk email untuk konfirmasi.'
  }
  if (lower.includes('user already registered')) {
    return 'Email ini sudah terdaftar. Silakan masuk menggunakan tab Masuk.'
  }
  if (lower.includes('password should be at least')) {
    return 'Password minimal harus terdiri dari 6 karakter.'
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Terlalu banyak percobaan. Tunggu beberapa saat sebelum mencoba lagi.'
  }
  return message
}

function getSafeRedirectPath(state: unknown): string {
  const from = (state as { from?: { pathname?: string; search?: string } } | null)?.from
  const pathname = from?.pathname
  if (
    typeof pathname === 'string' &&
    pathname.startsWith('/') &&
    !pathname.startsWith('//') &&
    pathname !== '/login' &&
    pathname !== '/register' &&
    pathname !== '/auth/callback'
  ) {
    return `${pathname}${from?.search || ''}`
  }
  return '/'
}

const GoogleIcon: React.FC = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
    />
  </svg>
)

export const AuthCard: React.FC<AuthCardProps> = ({ initialMode }) => {
  const navigate = useNavigate()
  const location = useLocation()
  const { signInWithGoogle } = useAuth()

  const [mode, setMode] = useState<AuthMode>(initialMode)
  const [forgotMode, setForgotMode] = useState(false)

  // Shared & Login fields
  const [email, setEmail] = useState(() => {
    try {
      return localStorage.getItem(REMEMBERED_EMAIL_KEY) || ''
    } catch {
      return ''
    }
  })
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBERED_EMAIL_KEY))
    } catch {
      return true
    }
  })
  const [showPassword, setShowPassword] = useState(false)

  // Register-only fields
  const [fullName, setFullName] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  // Status
  const [submitting, setSubmitting] = useState(false)
  const [googleBusy, setGoogleBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    setMode(initialMode)
    setForgotMode(false)
    setErrorMsg(null)
    setSuccessMsg(null)
  }, [initialMode])

  // Reset OAuth loading state when returning via browser Back button (bfcache) or switching back to tab
  useEffect(() => {
    const handlePageShow = () => {
      setGoogleBusy(false)
      setSubmitting(false)
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setGoogleBusy(false)
      }
    }
    const handleWindowFocus = () => {
      setGoogleBusy(false)
    }

    window.addEventListener('pageshow', handlePageShow)
    window.addEventListener('focus', handleWindowFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      window.removeEventListener('pageshow', handlePageShow)
      window.removeEventListener('focus', handleWindowFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  const switchMode = (next: AuthMode) => {
    setForgotMode(false)
    setErrorMsg(null)
    setSuccessMsg(null)
    setPassword('')
    setConfirmPassword('')
    setShowPassword(false)
    setShowConfirmPassword(false)
    setMode(next)

    const targetPath = next === 'login' ? '/login' : '/register'
    if (location.pathname !== targetPath) {
      navigate(targetPath, { replace: true, state: location.state })
    }
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setSuccessMsg(null)

    const cleanEmail = email.trim()
    if (!cleanEmail) {
      setErrorMsg('Alamat email wajib diisi.')
      return
    }
    if (!password) {
      setErrorMsg('Password wajib diisi.')
      return
    }

    setSubmitting(true)
    try {
      if (rememberMe) {
        localStorage.setItem(REMEMBERED_EMAIL_KEY, cleanEmail)
      } else {
        localStorage.removeItem(REMEMBERED_EMAIL_KEY)
      }

      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      })
      if (error) throw error

      if (sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)) {
        navigate('/invite', { replace: true })
      } else {
        navigate(getSafeRedirectPath(location.state), { replace: true })
      }
    } catch (err: any) {
      setErrorMsg(mapSupabaseAuthError(err?.message))
    } finally {
      setSubmitting(false)
    }
  }

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setSuccessMsg(null)

    const cleanName = fullName.trim()
    const cleanEmail = email.trim()

    if (cleanName.length < 2) {
      setErrorMsg('Nama lengkap minimal terdiri dari 2 karakter.')
      return
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Masukkan alamat email yang valid.')
      return
    }
    if (password.length < 6) {
      setErrorMsg('Password minimal harus terdiri dari 6 karakter.')
      return
    }
    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi password tidak cocok dengan password yang dimasukkan.')
      return
    }

    setSubmitting(true)
    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: cleanName,
          },
          emailRedirectTo: buildAppUrl('auth/callback'),
        },
      })
      if (error) throw error

      if (data.session) {
        if (sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)) {
          navigate('/invite', { replace: true })
        } else {
          navigate('/', { replace: true })
        }
        return
      }

      setSuccessMsg(
        'Akun berhasil dibuat! Silakan cek kotak masuk email Anda untuk memverifikasi akun sebelum masuk.'
      )
      setPassword('')
      setConfirmPassword('')
    } catch (err: any) {
      setErrorMsg(mapSupabaseAuthError(err?.message))
    } finally {
      setSubmitting(false)
    }
  }

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setSuccessMsg(null)

    const cleanEmail = email.trim()
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Masukkan alamat email akun Anda yang valid.')
      return
    }

    setSubmitting(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: buildAppUrl('auth/callback'),
      })
      if (error) throw error

      setSuccessMsg(
        'Tautan reset password telah dikirim jika email terdaftar. Silakan periksa kotak masuk atau folder spam Anda.'
      )
    } catch (err: any) {
      setErrorMsg(mapSupabaseAuthError(err?.message))
    } finally {
      setSubmitting(false)
    }
  }

  const handleGoogleAuth = async () => {
    setErrorMsg(null)
    setGoogleBusy(true)
    try {
      await signInWithGoogle()
    } catch (err: any) {
      setErrorMsg(mapSupabaseAuthError(err?.message))
      setGoogleBusy(false)
    }
  }

  const inputBaseClass =
    'w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-700/80 bg-[#0A1221] text-slate-100 placeholder:text-slate-500 transition-all focus:outline-none focus:border-emerald-400/80 focus:ring-2 focus:ring-emerald-500/25'

  return (
    <div className="w-full rounded-2xl border border-slate-700/60 bg-[#0F192B]/95 backdrop-blur-xl shadow-2xl shadow-black/50 p-5 sm:p-6">
      {/* Segmented Switch (Masuk | Daftar) */}
      {!forgotMode && (
        <div
          role="tablist"
          aria-label="Pilih mode autentikasi"
          className="grid grid-cols-2 gap-1 rounded-xl bg-[#080F1D] border border-slate-800 p-1 mb-4"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => switchMode('login')}
            className={`py-1.5 text-sm font-semibold rounded-lg transition-all duration-200 ${
              mode === 'login'
                ? 'bg-[#17253D] text-white shadow-sm border border-slate-700/70'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            Masuk
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => switchMode('register')}
            className={`py-1.5 text-sm font-semibold rounded-lg transition-all duration-200 ${
              mode === 'register'
                ? 'bg-[#17253D] text-white shadow-sm border border-slate-700/70'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            Daftar
          </button>
        </div>
      )}

      {/* Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="mb-3.5 p-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-300 text-xs flex items-start gap-2"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
          <span className="leading-snug">{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="mb-3.5 p-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 text-xs flex items-start gap-2"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-400" />
          <span className="leading-snug">{successMsg}</span>
        </div>
      )}

      {/* VIEW 1: FORGOT PASSWORD */}
      {forgotMode ? (
        <div key="forgot" className="auth-panel-enter space-y-5">
          <div className="space-y-1.5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 mb-1">
              <KeyRound className="h-5 w-5" />
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Reset Password
            </h2>
            <p className="text-sm text-slate-400">
              Masukkan email akun MyFinance Anda untuk menerima tautan pemulihan password.
            </p>
          </div>

          <form onSubmit={handleForgotPassword} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-300">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className={inputBaseClass}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-500 text-slate-950 font-semibold text-sm transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Mengirim Tautan...</span>
                </>
              ) : (
                <span>Kirim Tautan Reset</span>
              )}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setForgotMode(false)
              setErrorMsg(null)
              setSuccessMsg(null)
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-400 hover:text-emerald-400 transition-colors pt-1"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Kembali ke halaman Masuk</span>
          </button>
        </div>
      ) : mode === 'login' ? (
        /* VIEW 2: LOGIN */
        <div key="login" className="auth-panel-enter">
          <div className="mb-4">
            <h2 className="text-xl font-bold tracking-tight text-white">
              Selamat Datang Kembali
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Masuk untuk melanjutkan pengelolaan keuangan Anda.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="login-email" className="block text-xs font-medium text-slate-300">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className={inputBaseClass}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password Anda"
                  className={`${inputBaseClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me & Forgot Password */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 accent-emerald-500"
                />
                <span>Ingat saya</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  setForgotMode(true)
                  setErrorMsg(null)
                  setSuccessMsg(null)
                }}
                className="text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors"
              >
                Lupa password?
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting || googleBusy}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-500 text-slate-950 font-semibold text-sm transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Memproses...</span>
                </>
              ) : (
                <>
                  <span>Masuk</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Divider */}
          <div className="relative my-3.5">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-800" />
            </div>
            <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
              <span className="bg-[#0F192B] px-3 text-slate-500 font-medium">ATAU</span>
            </div>
          </div>

          {/* Google OAuth Button */}
          <button
            type="button"
            disabled={submitting || googleBusy}
            onClick={handleGoogleAuth}
            className="w-full py-2 px-4 rounded-xl border border-slate-700/80 bg-[#142035] hover:bg-[#192842] text-slate-100 font-medium text-sm transition-colors flex items-center justify-center gap-2.5 disabled:opacity-50"
          >
            {googleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
            <span>{googleBusy ? 'Menghubungkan Google...' : 'Masuk dengan Google'}</span>
          </button>

          <p className="text-center text-xs text-slate-400 mt-4">
            Belum punya akun?{' '}
            <button
              type="button"
              onClick={() => switchMode('register')}
              className="text-emerald-400 hover:text-emerald-300 font-semibold transition-colors"
            >
              Daftar sekarang
            </button>
          </p>
        </div>
      ) : (
        /* VIEW 3: REGISTER */
        <div key="register" className="auth-panel-enter">
          <div className="mb-3.5">
            <h2 className="text-xl font-bold tracking-tight text-white">
              Buat Akun MyFinance
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
              Mulai kelola keuangan pribadi maupun keluarga dengan lebih mudah.
            </p>
          </div>

          <form onSubmit={handleRegister} className="space-y-2.5">
            <div className="space-y-1">
              <label htmlFor="register-name" className="block text-xs font-medium text-slate-300">
                Nama Lengkap
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="register-name"
                  type="text"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Contoh: Riki Teguh Maulana"
                  className={inputBaseClass}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="register-email" className="block text-xs font-medium text-slate-300">
                Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="register-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className={inputBaseClass}
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="register-password"
                className="block text-xs font-medium text-slate-300"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="register-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className={`${inputBaseClass} pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="register-confirm-password"
                className="block text-xs font-medium text-slate-300"
              >
                Konfirmasi Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="register-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Ulangi password Anda"
                  className={`${inputBaseClass} pr-10 ${
                    confirmPassword.length > 0 && confirmPassword !== password
                      ? 'border-rose-500/70 focus:border-rose-400 focus:ring-rose-500/25'
                      : ''
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={
                    showConfirmPassword
                      ? 'Sembunyikan konfirmasi password'
                      : 'Tampilkan konfirmasi password'
                  }
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {confirmPassword.length > 0 && confirmPassword !== password && (
                <p className="text-[11px] text-rose-400">Password belum cocok.</p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || googleBusy}
              className="w-full py-2 px-4 mt-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-500 text-slate-950 font-semibold text-sm transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Membuat Akun...</span>
                </>
              ) : (
                <>
                  <span>Buat Akun</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Divider */}
          <div className="relative my-3">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-800" />
            </div>
            <div className="relative flex justify-center text-[11px] uppercase tracking-wider">
              <span className="bg-[#0F192B] px-3 text-slate-500 font-medium">ATAU</span>
            </div>
          </div>

          {/* Google OAuth Button */}
          <button
            type="button"
            disabled={submitting || googleBusy}
            onClick={handleGoogleAuth}
            className="w-full py-2 px-4 rounded-xl border border-slate-700/80 bg-[#142035] hover:bg-[#192842] text-slate-100 font-medium text-sm transition-colors flex items-center justify-center gap-2.5 disabled:opacity-50"
          >
            {googleBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <GoogleIcon />}
            <span>{googleBusy ? 'Menghubungkan Google...' : 'Daftar dengan Google'}</span>
          </button>

          <p className="text-center text-xs text-slate-400 mt-3.5">
            Sudah punya akun?{' '}
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="text-emerald-400 hover:text-emerald-300 font-semibold transition-colors"
            >
              Masuk sekarang
            </button>
          </p>
        </div>
      )}
    </div>
  )
}
