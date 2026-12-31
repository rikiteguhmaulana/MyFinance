import React, { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  Wallet,
  ArrowLeftRight,
  PieChart,
  CalendarClock,
  HandCoins,
  Sparkles,
  BarChart3,
  Settings,
  Users,
  UserCog,
  Menu,
  X,
  LogOut,
  ChevronDown,
  Check,
  AlertTriangle,
  Mail,
  PlusCircle,
  Loader2,
} from 'lucide-react'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { BrandLogo } from '@/components/ui/brand-logo'
import { ConfirmModal } from '@/components/ui/confirm-modal'
import { cn } from '@/lib/utils'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import { familyService } from '@/services/family.service'

interface NavItem {
  name: string
  to: string
  icon: React.ComponentType<{ className?: string }>
  badgeCount?: number
}

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || 'U').trim()
  const parts = source.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase()
  }
  return source.slice(0, 2).toUpperCase()
}

export function AppLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [familyMenuOpen, setFamilyMenuOpen] = useState(false)
  const [logoutModalOpen, setLogoutModalOpen] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const [switchingFamilyId, setSwitchingFamilyId] = useState<string | null>(null)
  const [onboardingBusy, setOnboardingBusy] = useState(false)
  const [onboardingError, setOnboardingError] = useState<string | null>(null)

  const location = useLocation()
  const navigate = useNavigate()
  const { user, profile, signOut, refreshProfile } = useAuth()
  const {
    activeFamily,
    activeRole,
    myFamilies,
    pendingInvitations,
    needsOnboardingChoice,
    switchFamily,
    refreshFamilies,
    forceCreateFirstFamily,
  } = useFamily()

  const isFamilyMode = activeFamily?.workspace_mode === 'family'

  const navItems: NavItem[] = [
    { name: 'Dashboard', to: '/', icon: LayoutDashboard },
    { name: 'Akun', to: '/accounts', icon: Wallet },
    { name: 'Transaksi', to: '/transactions', icon: ArrowLeftRight },
    { name: 'Anggaran', to: '/budgets', icon: PieChart },
    { name: 'Tagihan', to: '/bills', icon: CalendarClock },
    { name: 'Hutang & Piutang', to: '/debts', icon: HandCoins },
    { name: 'Wishlist & Goals', to: '/wishlist', icon: Sparkles },
    { name: 'Laporan', to: '/reports', icon: BarChart3 },
    { name: 'Ruang Keluarga', to: '/settings/family', icon: Users, badgeCount: pendingInvitations.length },
    ...(activeRole === 'owner' && isFamilyMode
      ? [{ name: 'Kelola Pengguna', to: '/users', icon: UserCog }]
      : []),
    { name: 'Pengaturan', to: '/settings', icon: Settings },
  ]

  const displayName = profile?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Pengguna'
  const displayEmail = user?.email || ''
  const avatarUrl = profile?.avatar_url || null
  const initials = getInitials(displayName, displayEmail)
  const isArchived = activeFamily?.lifecycle_status === 'archived'

  const handleLogout = async () => {
    setLoggingOut(true)
    try {
      await signOut()
      setLogoutModalOpen(false)
      navigate('/login', { replace: true })
    } catch (err) {
      console.error('Logout error:', err)
    } finally {
      setLoggingOut(false)
    }
  }

  const handleSwitchFamily = async (familyId: string) => {
    if (familyId === activeFamily?.id) {
      setFamilyMenuOpen(false)
      return
    }
    setSwitchingFamilyId(familyId)
    try {
      await switchFamily(familyId)
      setFamilyMenuOpen(false)
      setMobileMenuOpen(false)
    } catch (err) {
      console.error('Switch family error:', err)
    } finally {
      setSwitchingFamilyId(null)
    }
  }

  const handleAcceptPendingInvite = async (invitationId: string) => {
    setOnboardingBusy(true)
    setOnboardingError(null)
    try {
      const res = await familyService.acceptInvitationById(invitationId)
      if (res.status === 'INVITATION_EXPIRED') {
        setOnboardingError('Undangan ini sudah kedaluwarsa.')
        await refreshFamilies()
        return
      }
      await refreshProfile()
      await refreshFamilies()
    } catch (err: any) {
      setOnboardingError(err?.message || 'Gagal menerima undangan.')
    } finally {
      setOnboardingBusy(false)
    }
  }

  const handleForceCreateFamily = async () => {
    setOnboardingBusy(true)
    setOnboardingError(null)
    try {
      await forceCreateFirstFamily()
    } catch (err: any) {
      setOnboardingError(err?.message || 'Gagal membuat keluarga baru.')
    } finally {
      setOnboardingBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-background flex flex-col md:flex-row text-foreground">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex flex-col w-64 sticky top-0 h-screen border-r border-border bg-card/60 backdrop-blur-md p-3.5 shrink-0 overflow-hidden">
        <div className="flex items-center gap-3 px-2 py-2 mb-1.5 shrink-0">
          <BrandLogo className="h-9 w-9 rounded-xl shadow-md shadow-primary/20" />
          <div>
            <h1 className="font-bold text-base leading-tight tracking-tight">MyFinance</h1>
            <p className="text-[11px] text-muted-foreground">Personal &amp; Family Finance</p>
          </div>
        </div>

        {/* Active Workspace Switcher */}
        <div className="relative mb-2 shrink-0">
          <button
            type="button"
            onClick={() => setFamilyMenuOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-muted/40 hover:bg-muted/70 transition-colors text-left"
          >
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">
                {isFamilyMode ? 'Ruang Keluarga' : 'Mode Pribadi'}
              </p>
              <p className="text-xs font-semibold truncate text-foreground">
                {activeFamily?.name || 'Memuat ruang...'}
              </p>
            </div>
            <ChevronDown
              className={cn(
                'h-4 w-4 text-muted-foreground shrink-0 transition-transform',
                familyMenuOpen && 'rotate-180'
              )}
            />
          </button>

          {familyMenuOpen && (
            <div className="absolute left-0 right-0 mt-1 z-40 rounded-lg border border-border bg-card shadow-lg p-1.5 space-y-1">
              {myFamilies.map((item) => {
                const isSelected = item.family_id === activeFamily?.id
                const famName = item.families?.name || 'Ruang Keuangan'
                const famArchived = item.families?.lifecycle_status === 'archived'
                const isPersonalWorkspace = item.families?.workspace_mode === 'personal'
                return (
                  <button
                    key={item.family_id}
                    type="button"
                    disabled={switchingFamilyId === item.family_id}
                    onClick={() => handleSwitchFamily(item.family_id)}
                    className={cn(
                      'w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-xs transition-colors text-left',
                      isSelected
                        ? 'bg-primary/10 text-primary font-semibold'
                        : 'hover:bg-muted text-foreground'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate">{famName}</p>
                      <p className="text-[10px] text-muted-foreground capitalize">
                        {isPersonalWorkspace ? 'Pribadi' : item.role} {famArchived ? '• Arsip' : ''}
                      </p>
                    </div>
                    {switchingFamilyId === item.family_id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    ) : isSelected ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : null}
                  </button>
                )
              })}
              <div className="border-t border-border pt-1 mt-1">
                <button
                  type="button"
                  onClick={() => {
                    setFamilyMenuOpen(false)
                    navigate('/settings/family')
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-primary hover:bg-primary/10 font-medium"
                >
                  <PlusCircle className="h-3.5 w-3.5" />
                  <span>{isFamilyMode ? 'Kelola Ruang Keluarga' : 'Aktifkan Ruang Keluarga'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 min-h-0 space-y-0.5 py-0.5 overflow-y-auto no-scrollbar">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = location.pathname === item.to
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={cn(
                  'flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-primary/10 text-primary font-semibold'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-primary' : 'text-muted-foreground')} />
                  <span className="truncate">{item.name}</span>
                </span>
                {item.badgeCount && item.badgeCount > 0 ? (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-primary text-primary-foreground">
                    {item.badgeCount}
                  </span>
                ) : null}
              </NavLink>
            )
          })}
        </nav>

        {/* Bottom User Profile + Theme + Logout */}
        <div className="pt-2.5 border-t border-border mt-auto space-y-2 shrink-0">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs text-muted-foreground font-medium">Tema</span>
            <ThemeToggle />
          </div>

          <div className="rounded-xl border border-border bg-muted/30 p-2.5 space-y-2.5">
            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="w-full flex items-center gap-2.5 text-left hover:opacity-85 transition-opacity"
              title="Buka Pengaturan Profil"
            >
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-full object-cover border border-border shrink-0"
                />
              ) : (
                <div className="h-9 w-9 rounded-full bg-primary/15 text-primary flex items-center justify-center font-bold text-xs shrink-0">
                  {initials}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-semibold text-foreground truncate">{displayName}</p>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium capitalize shrink-0">
                    {isFamilyMode ? activeRole || 'member' : 'Pribadi'}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground truncate">{displayEmail}</p>
              </div>
            </button>

            <button
              type="button"
              disabled={loggingOut}
              onClick={() => setLogoutModalOpen(true)}
              className="w-full flex items-center justify-center gap-2 py-1.5 px-3 rounded-lg border border-destructive/30 bg-destructive/5 hover:bg-destructive/15 text-destructive text-xs font-medium transition-colors disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{loggingOut ? 'Keluar...' : 'Keluar Akun'}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between border-b border-border bg-card/85 backdrop-blur-md px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo className="h-8 w-8 rounded-lg shadow" />
          <div className="min-w-0">
            <span className="font-bold text-sm tracking-tight block leading-tight">MyFinance</span>
            <span className="text-[11px] text-muted-foreground truncate block max-w-[160px]">
              {activeFamily?.name || displayName}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="flex items-center gap-1.5 rounded-full border border-border p-0.5 pr-2 bg-muted/40"
            aria-label="Profil Akun"
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-7 w-7 rounded-full object-cover"
              />
            ) : (
              <div className="h-7 w-7 rounded-full bg-primary/15 text-primary flex items-center justify-center font-bold text-[10px]">
                {initials}
              </div>
            )}
            <span className="text-xs font-medium max-w-[80px] truncate">{displayName.split(' ')[0]}</span>
          </button>

          <button
            type="button"
            className="p-2 rounded-lg border border-border text-muted-foreground hover:text-foreground"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle Navigation Menu"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 top-[57px] z-40 bg-background/95 backdrop-blur-sm p-4 flex flex-col overflow-y-auto">
          {/* Mobile Account Summary */}
          <div className="rounded-xl border border-border bg-card p-3 mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover border border-border shrink-0"
                />
              ) : (
                <div className="h-10 w-10 rounded-full bg-primary/15 text-primary flex items-center justify-center font-bold text-sm shrink-0">
                  {initials}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{displayName}</p>
                <p className="text-xs text-muted-foreground truncate">{displayEmail}</p>
              </div>
            </div>
            <ThemeToggle />
          </div>

          {/* Mobile Workspace Switcher */}
          {myFamilies.length > 0 && (
            <div className="mb-4 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-1">
                Ruang Aktif
              </p>
              <div className="flex flex-wrap gap-1.5">
                {myFamilies.map((item) => (
                  <button
                    key={item.family_id}
                    type="button"
                    onClick={() => handleSwitchFamily(item.family_id)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors',
                      item.family_id === activeFamily?.id
                        ? 'bg-primary/10 border-primary text-primary'
                        : 'bg-card border-border text-foreground'
                    )}
                  >
                    {item.families?.name} ({item.families?.workspace_mode === 'personal' ? 'Pribadi' : item.role})
                  </button>
                ))}
              </div>
            </div>
          )}

          <nav className="space-y-1 flex-1 pb-4">
            {navItems.map((item) => {
              const Icon = item.icon
              const isActive = location.pathname === item.to
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'flex items-center justify-between gap-3 px-4 py-3 rounded-lg text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-primary/10 text-primary font-semibold'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  )}
                >
                  <span className="flex items-center gap-3">
                    <Icon className={cn('h-5 w-5', isActive ? 'text-primary' : 'text-muted-foreground')} />
                    {item.name}
                  </span>
                  {item.badgeCount && item.badgeCount > 0 ? (
                    <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-primary text-primary-foreground">
                      {item.badgeCount}
                    </span>
                  ) : null}
                </NavLink>
              )
            })}
          </nav>

          <button
            type="button"
            disabled={loggingOut}
            onClick={() => setLogoutModalOpen(true)}
            className="mt-auto mb-16 w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-sm font-semibold"
          >
            <LogOut className="h-4 w-4" />
            <span>{loggingOut ? 'Sedang Keluar...' : 'Keluar dari Akun'}</span>
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-6">
        {isArchived && (
          <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-2.5 text-amber-800 dark:text-amber-300 text-xs sm:text-sm flex items-center justify-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              <strong>Mode Arsip (Read-Only):</strong> Keluarga <strong>{activeFamily?.name}</strong> sedang diarsipkan. Semua perubahan dibekukan hingga Owner mengaktifkannya kembali.
            </span>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full">
          {needsOnboardingChoice ? (
            <div className="max-w-lg mx-auto mt-8 rounded-xl border border-border bg-card p-6 shadow-sm space-y-5">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-lg bg-primary/10 text-primary shrink-0">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold">Anda Memiliki Undangan Ruang Keluarga</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    Email <strong>{displayEmail}</strong> diundang untuk bergabung ke Ruang Keluarga berikut. Pilih undangan untuk bergabung, atau mulai dengan Mode Pribadi terlebih dahulu.
                  </p>
                </div>
              </div>

              {onboardingError && (
                <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive">
                  {onboardingError}
                </div>
              )}

              <div className="space-y-2.5">
                {pendingInvitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border bg-muted/30"
                  >
                    <div>
                      <p className="text-sm font-semibold">Undangan Peran: <span className="capitalize">{inv.role}</span></p>
                      <p className="text-xs text-muted-foreground">
                        Berlaku hingga {new Date(inv.expires_at).toLocaleDateString('id-ID')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={onboardingBusy}
                      onClick={() => handleAcceptPendingInvite(inv.id)}
                      className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50"
                    >
                      Terima
                    </button>
                  </div>
                ))}
              </div>

              <div className="border-t border-border pt-4 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={onboardingBusy}
                  onClick={handleForceCreateFamily}
                  className="w-full py-2.5 px-4 rounded-lg border border-border bg-background hover:bg-muted text-sm font-medium transition-colors disabled:opacity-50"
                >
                  {onboardingBusy ? 'Memproses...' : 'Mulai dengan Mode Pribadi Saja'}
                </button>
              </div>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-card/90 backdrop-blur-lg px-2 py-1.5 flex justify-around items-center">
        {navItems.slice(0, 5).map((item) => {
          const Icon = item.icon
          const isActive = location.pathname === item.to
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={cn(
                'flex flex-col items-center justify-center py-1 px-2 rounded-md text-[10px] font-medium transition-colors min-w-[56px]',
                isActive ? 'text-primary font-bold' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className={cn('h-5 w-5 mb-0.5', isActive ? 'text-primary' : 'text-muted-foreground')} />
              <span>{item.name}</span>
            </NavLink>
          )
        })}
      </nav>
      {/* Logout Confirmation Modal (Ya / Tidak) */}
      <ConfirmModal
        open={logoutModalOpen}
        onClose={() => setLogoutModalOpen(false)}
        onConfirm={handleLogout}
        title="Keluar dari Akun?"
        description={`Apakah Anda yakin ingin keluar dari akun ${displayEmail || displayName}? Anda perlu login kembali untuk mengakses data keuangan Anda.`}
        confirmLabel="Ya, Keluar"
        cancelLabel="Tidak"
        variant="destructive"
        busy={loggingOut}
        busyLabel="Sedang Keluar..."
      />
    </div>
  )
}
