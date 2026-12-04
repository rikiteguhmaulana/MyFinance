import React from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { BrandLogo } from '@/components/ui/brand-logo'
import { Loader2 } from 'lucide-react'

const AuthLoadingScreen: React.FC<{ message: string }> = ({ message }) => (
  <div className="min-h-screen flex flex-col items-center justify-center bg-[#070C16] text-slate-100 p-4">
    <BrandLogo className="h-11 w-11 rounded-xl shadow-lg shadow-emerald-500/20 mb-4" />
    <div className="flex items-center gap-2 text-sm text-slate-300">
      <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
      <span>{message}</span>
    </div>
  </div>
)

export const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, session, loading } = useAuth()
  const location = useLocation()

  // Block rendering any protected UI until initial session hydration completes (prevents dashboard flash)
  if (loading) {
    return <AuthLoadingScreen message="Memeriksa sesi akun Anda..." />
  }

  if (!user || !session) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return <>{children}</>
}

export const GuestRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, session, loading } = useAuth()

  if (loading) {
    return <AuthLoadingScreen message="Memeriksa autentikasi..." />
  }

  if (user && session) {
    return <Navigate to="/" replace />
  }

  return <>{children}</>
}
