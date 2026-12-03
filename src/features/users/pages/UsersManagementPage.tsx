import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useAuth } from '@/contexts/AuthContext'
import { useFamily } from '@/contexts/FamilyContext'
import { usersService, type ManagedFamilyUser } from '@/services/users.service'
import type { FamilyRole } from '@/types/database.types'
import {
  UserCog,
  ShieldAlert,
  ShieldCheck,
  Crown,
  Users,
  Clock,
  CalendarDays,
  LogIn,
  Pencil,
  Trash2,
  RefreshCw,
  Search,
  UserPlus,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  X,
} from 'lucide-react'

function formatDateTimeWIB(iso: string | null | undefined): string {
  if (!iso) return 'Belum pernah login'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '-'
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date) + ' WIB'
  )
}

function getInitials(name?: string | null, email?: string | null): string {
  const source = (name || email || 'U').trim()
  const parts = source.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) {
    return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase()
  }
  return source.slice(0, 2).toUpperCase()
}

export function UsersManagementPage() {
  const navigate = useNavigate()
  const { user, refreshProfile } = useAuth()
  const { activeFamily, activeRole, refreshFamilies } = useFamily()

  const [users, setUsers] = useState<ManagedFamilyUser[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'all' | FamilyRole>('all')
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  // Edit / Delete panel state
  const [editingUser, setEditingUser] = useState<ManagedFamilyUser | null>(null)
  const [editFullName, setEditFullName] = useState('')
  const [editRole, setEditRole] = useState<'admin' | 'member'>('member')
  const [deletingUser, setDeletingUser] = useState<ManagedFamilyUser | null>(null)

  const isOwner = activeRole === 'owner'
  const isFamilyArchived = activeFamily?.lifecycle_status === 'archived'
  const canMutate = isOwner && !isFamilyArchived

  const loadUsers = useCallback(async () => {
    if (!activeFamily || !isOwner) {
      setUsers([])
      setLoading(false)
      return
    }
    try {
      setLoading(true)
      const data = await usersService.getFamilyUsers(activeFamily.id)
      setUsers(data)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat daftar pengguna.'
      setFeedback({
        type: 'error',
        text: msg.includes('get_family_users_for_owner')
          ? `${msg} — Pastikan Migrasi SQL 20 (Owner User Management) sudah dijalankan di Supabase SQL Editor.`
          : msg,
      })
    } finally {
      setLoading(false)
    }
  }, [activeFamily, isOwner])

  useEffect(() => {
    loadUsers()
  }, [loadUsers])

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase()
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false
      if (!q) return true
      return (
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      )
    })
  }, [users, search, roleFilter])

  const stats = useMemo(() => {
    const loggedIn = users.filter((u) => !!u.last_sign_in_at).length
    const admins = users.filter((u) => u.role === 'admin').length
    const members = users.filter((u) => u.role === 'member').length
    return { total: users.length, loggedIn, admins, members }
  }, [users])

  const openEdit = (target: ManagedFamilyUser) => {
    setFeedback(null)
    setDeletingUser(null)
    setEditingUser(target)
    setEditFullName(target.full_name)
    setEditRole(target.role === 'admin' ? 'admin' : 'member')
  }

  const openDelete = (target: ManagedFamilyUser) => {
    setFeedback(null)
    setEditingUser(null)
    setDeletingUser(target)
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeFamily || !editingUser || !canMutate) return

    if (!editFullName.trim()) {
      setFeedback({ type: 'error', text: 'Nama lengkap tidak boleh kosong.' })
      return
    }

    try {
      setBusy(true)
      setFeedback(null)
      await usersService.updateFamilyUser({
        familyId: activeFamily.id,
        targetUserId: editingUser.user_id,
        fullName: editFullName.trim(),
        newRole: editingUser.role === 'owner' ? null : editRole,
      })

      setFeedback({
        type: 'success',
        text: `Data pengguna "${editFullName.trim()}" berhasil diperbarui dan disinkronkan.`,
      })
      const editedSelf = editingUser.user_id === user?.id
      setEditingUser(null)
      await loadUsers()
      await refreshFamilies()
      if (editedSelf) {
        await refreshProfile()
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui data pengguna.',
      })
    } finally {
      setBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!activeFamily || !deletingUser || !canMutate) return

    try {
      setBusy(true)
      setFeedback(null)
      await usersService.removeFamilyUser(activeFamily.id, deletingUser.user_id)
      setFeedback({
        type: 'success',
        text: `Pengguna "${deletingUser.full_name}" berhasil dihapus dari keluarga dan aksesnya langsung dicabut.`,
      })
      setDeletingUser(null)
      await loadUsers()
      await refreshFamilies()
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus pengguna.',
      })
    } finally {
      setBusy(false)
    }
  }

  // Strict Owner-Only Guard
  if (!isOwner) {
    return (
      <div className="max-w-lg mx-auto mt-10">
        <Card className="border-destructive/40">
          <CardHeader className="text-center space-y-3">
            <div className="mx-auto h-12 w-12 rounded-full bg-destructive/15 text-destructive flex items-center justify-center">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <CardTitle>Akses Khusus Owner</CardTitle>
            <CardDescription>
              Halaman <strong>Kelola Pengguna</strong> hanya dapat dilihat dan dikelola oleh{' '}
              <strong>Owner</strong> keluarga aktif. Peran Anda saat ini:{' '}
              <span className="capitalize font-semibold text-foreground">
                {activeRole || 'tidak diketahui'}
              </span>
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="flex justify-center">
            <Button variant="primary" onClick={() => navigate('/')}>
              Kembali ke Dashboard
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <UserCog className="h-6 w-6 text-primary" />
              Kelola Pengguna
            </h2>
            <Badge variant="outline" className="gap-1 border-amber-500/40 text-amber-600 dark:text-amber-400">
              <Crown className="h-3 w-3" />
              Khusus Owner
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Pantau pengguna yang bergabung di <strong>{activeFamily?.name}</strong>, waktu login
            terakhir, tanggal bergabung, serta kelola peran dan akses pengguna.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={loading || busy}
            onClick={loadUsers}
            className="gap-1.5"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => navigate('/settings/family')}
            className="gap-1.5"
          >
            <UserPlus className="h-4 w-4" />
            Undang Pengguna
          </Button>
        </div>
      </div>

      {/* Archived Notice */}
      {isFamilyArchived && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          Keluarga sedang diarsipkan (mode baca saja). Edit dan hapus pengguna dinonaktifkan hingga
          keluarga diaktifkan kembali.
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border p-4 text-sm flex items-start justify-between gap-3 ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-300'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100"
            aria-label="Tutup pesan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Pengguna</CardTitle>
            <Users className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
            <p className="text-xs text-muted-foreground mt-1">
              Terdaftar di {activeFamily?.name}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Aktivitas Login</CardTitle>
            <LogIn className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {stats.loggedIn} / {stats.total}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Pengguna yang memiliki catatan login aktif
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Komposisi Peran</CardTitle>
            <ShieldCheck className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              1 Owner • {stats.admins} Admin • {stats.members} Member
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Hanya Owner yang dapat mengelola akses ini
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Edit User Floating Modal */}
      <Modal
        open={!!editingUser && canMutate}
        onClose={() => setEditingUser(null)}
        disableClose={busy}
        ariaLabel="Edit Pengguna"
      >
        {editingUser && (
          <Card className="border-primary/40 bg-card">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="text-base">
                  Edit Pengguna: {editingUser.full_name}
                </CardTitle>
                <CardDescription>
                  Email: <strong>{editingUser.email}</strong> • Bergabung:{' '}
                  <strong>{formatDateTimeWIB(editingUser.joined_at)}</strong>
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setEditingUser(null)}>
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveEdit} className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={editFullName}
                    onChange={(e) => setEditFullName(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Peran Pengguna</label>
                  {editingUser.role === 'owner' ? (
                    <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                      Owner (tidak dapat diturunkan dari sini; gunakan Transfer Kepemilikan di
                      Pengaturan Keluarga)
                    </div>
                  ) : (
                    <select
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value as 'admin' | 'member')}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    >
                      <option value="member">Member (Akses standar, edit/hapus catatan sendiri)</option>
                      <option value="admin">Admin (Kelola akun, kategori, &amp; semua transaksi)</option>
                    </select>
                  )}
                </div>

                <div className="sm:col-span-2 flex justify-end gap-2 pt-2 border-t border-border">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => setEditingUser(null)}
                  >
                    Batal
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={busy}>
                    {busy && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
                    Simpan Perubahan
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </Modal>

      {/* Delete User Confirmation Floating Modal */}
      <Modal
        open={!!deletingUser && canMutate}
        onClose={() => setDeletingUser(null)}
        disableClose={busy}
        ariaLabel="Hapus Pengguna"
      >
        {deletingUser && (
          <Card className="border-destructive/50 bg-card">
            <CardHeader className="flex flex-row items-start justify-between pb-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-lg bg-destructive/15 text-destructive shrink-0 mt-0.5">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base text-destructive">
                    Hapus Pengguna: {deletingUser.full_name}
                  </CardTitle>
                  <CardDescription>
                    {deletingUser.email} • Peran:{' '}
                    <span className="capitalize font-semibold">{deletingUser.role}</span>
                  </CardDescription>
                </div>
              </div>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDeletingUser(null)}>
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-xs text-muted-foreground">
                Pengguna ini akan segera dikeluarkan dari ruang keluarga{' '}
                <strong>{activeFamily?.name}</strong> dan tidak dapat lagi melihat atau mengakses data
                keuangan keluarga. Riwayat transaksi yang pernah dicatat tetap tersimpan dengan aman
                demi keutuhan saldo keluarga.
              </p>
              <div className="flex justify-end gap-2 pt-2 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => setDeletingUser(null)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={handleConfirmDelete}
                  className="gap-1.5"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Hapus Pengguna dari Keluarga
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </Modal>

      {/* Search & Role Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau email pengguna..."
            className="w-full rounded-lg border border-input bg-background pl-9 pr-3 py-2 text-sm"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'owner', label: 'Owner' },
              { id: 'admin', label: 'Admin' },
              { id: 'member', label: 'Member' },
            ] as const
          ).map((f) => (
            <Button
              key={f.id}
              size="sm"
              variant={roleFilter === f.id ? 'primary' : 'outline'}
              onClick={() => setRoleFilter(f.id)}
            >
              {f.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Users List */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Daftar Pengguna &amp; Log Waktu</CardTitle>
          <CardDescription>
            Menampilkan {filteredUsers.length} dari {users.length} pengguna (Zona Waktu WIB / Asia
            Jakarta)
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat data pengguna...
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Tidak ada pengguna yang cocok dengan filter pencarian.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {filteredUsers.map((u) => {
                const isSelf = u.user_id === user?.id
                const isTargetOwner = u.role === 'owner'
                const initials = getInitials(u.full_name, u.email)

                return (
                  <div
                    key={u.member_id}
                    className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    {/* User Identity */}
                    <div className="flex items-start gap-3 min-w-0">
                      {u.avatar_url ? (
                        <img
                          src={u.avatar_url}
                          alt={u.full_name}
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded-full object-cover border border-border shrink-0"
                        />
                      ) : (
                        <div className="h-10 w-10 rounded-full bg-primary/15 text-primary flex items-center justify-center font-bold text-xs shrink-0">
                          {initials}
                        </div>
                      )}

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold truncate">{u.full_name}</p>
                          {isSelf && (
                            <Badge variant="secondary" className="text-[10px]">
                              Anda
                            </Badge>
                          )}
                          <Badge
                            variant={
                              isTargetOwner
                                ? 'warning'
                                : u.role === 'admin'
                                ? 'success'
                                : 'outline'
                            }
                            className="capitalize text-[11px]"
                          >
                            {u.role}
                          </Badge>
                          <Badge variant="outline" className="text-[10px] capitalize">
                            {u.auth_provider || 'email'}
                          </Badge>
                        </div>

                        <p className="text-xs text-muted-foreground truncate">{u.email}</p>

                        {/* Join & Last Login Timestamps */}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            <CalendarDays className="h-3.5 w-3.5 text-primary shrink-0" />
                            <span>
                              Bergabung:{' '}
                              <strong className="text-foreground">
                                {formatDateTimeWIB(u.joined_at)}
                              </strong>
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                            <span>
                              Terakhir Login:{' '}
                              <strong className="text-foreground">
                                {formatDateTimeWIB(u.last_sign_in_at)}
                              </strong>
                            </span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Owner Actions */}
                    {canMutate && (
                      <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => openEdit(u)}
                          className="gap-1.5"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        {!isTargetOwner && !isSelf && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => openDelete(u)}
                            className="gap-1.5 border-rose-500/40 text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 dark:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
