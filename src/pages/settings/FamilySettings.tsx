import React, { useState, useEffect, useCallback } from 'react';
import { useFamily } from '@/contexts/FamilyContext';
import { useAuth } from '@/contexts/AuthContext';
import { familyService, type FamilyInvitation, type Category } from '@/services/family.service';
import { buildAppUrl } from '@/lib/utils';
import { ConfirmModal } from '@/components/ui/confirm-modal';
import {
  Users,
  Mail,
  Copy,
  Check,
  AlertTriangle,
  Plus,
  Tag,
  RefreshCw,
  Pencil,
  Archive,
  RotateCcw,
  LogOut,
  Crown,
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Lock,
} from 'lucide-react';

const ICON_OPTIONS = [
  'wallet',
  'briefcase',
  'trending-up',
  'gift',
  'utensils',
  'car',
  'shopping-bag',
  'zap',
  'film',
  'heart-pulse',
  'graduation-cap',
  'receipt',
  'tag',
  'home',
];

export const FamilySettings: React.FC = () => {
  const {
    activeFamily,
    activeRole,
    members,
    categories,
    pendingInvitations,
    refreshFamilies,
    myFamilies,
    switchFamily,
  } = useFamily();
  const { user, profile, refreshProfile } = useAuth();

  // Feedback state
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    variant: 'destructive' | 'warning' | 'primary';
    action: () => Promise<void>;
  } | null>(null);

  // Activate Ruang Keluarga from Personal Mode
  const defaultFamilySuggestion = `Keluarga ${profile?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Saya'}`;
  const [activateFamilyName, setActivateFamilyName] = useState(defaultFamilySuggestion);

  // Create family state
  const [newFamilyName, setNewFamilyName] = useState('');
  const [showCreateFamily, setShowCreateFamily] = useState(false);

  // Rename active family state
  const [editingFamilyName, setEditingFamilyName] = useState(false);
  const [familyNameInput, setFamilyNameInput] = useState('');

  // Invite state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'member'>('member');
  const [outgoingInvitations, setOutgoingInvitations] = useState<FamilyInvitation[]>([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [createdInviteLink, setCreatedInviteLink] = useState<string | null>(null);

  // Create category state
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'income' | 'expense'>('expense');
  const [catIcon, setCatIcon] = useState('tag');
  const [catColor, setCatColor] = useState('#3B82F6');

  // Edit category state
  const [editingCat, setEditingCat] = useState<Category | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatIcon, setEditCatIcon] = useState('tag');
  const [editCatColor, setEditCatColor] = useState('#3B82F6');

  const isOwner = activeRole === 'owner';
  const isAdmin = activeRole === 'admin' || isOwner;
  const isArchived = activeFamily?.lifecycle_status === 'archived';
  const isFamilyMode = activeFamily?.workspace_mode === 'family';

  const notify = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
  };

  const loadOutgoingInvitations = useCallback(async () => {
    if (!activeFamily || !isAdmin || !isFamilyMode) {
      setOutgoingInvitations([]);
      return;
    }
    try {
      const invs = await familyService.getInvitations(activeFamily.id);
      setOutgoingInvitations(invs);
    } catch (err) {
      console.error('Failed to load outgoing invitations:', err);
    }
  }, [activeFamily, isAdmin, isFamilyMode]);

  useEffect(() => {
    setFamilyNameInput(activeFamily?.name || '');
    setEditingFamilyName(false);
    setCreatedInviteLink(null);
    loadOutgoingInvitations();
  }, [activeFamily?.id, activeFamily?.name, loadOutgoingInvitations]);

  const handleEnableFamilyWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFamily) return;
    setBusy(true);
    setFeedback(null);
    try {
      await familyService.enableFamilyWorkspace(activeFamily.id, activateFamilyName);
      await refreshProfile();
      await refreshFamilies();
      notify('success', 'Fitur Ruang Keluarga berhasil diaktifkan! Anda sekarang dapat mengundang anggota keluarga.');
    } catch (err: any) {
      const msg = err?.message || 'Gagal mengaktifkan Ruang Keluarga.';
      notify(
        'error',
        msg.includes('enable_family_workspace') || msg.includes('schema cache')
          ? 'Migrasi SQL 21 & 22 belum dijalankan di Supabase. Jalankan file migrasi 20261201000021 dan 20261201000022 di Supabase SQL Editor lalu muat ulang halaman.'
          : msg
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      await familyService.createFamily(newFamilyName);
      setNewFamilyName('');
      setShowCreateFamily(false);
      await refreshProfile();
      await refreshFamilies();
      notify('success', 'Keluarga baru berhasil dibuat dengan 14 kategori default.');
    } catch (err: any) {
      notify('error', err?.message || 'Gagal membuat keluarga baru.');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameFamily = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFamily) return;
    setBusy(true);
    setFeedback(null);
    try {
      await familyService.updateFamilyInfo(activeFamily.id, familyNameInput);
      setEditingFamilyName(false);
      await refreshFamilies();
      notify('success', 'Nama keluarga berhasil diperbarui.');
    } catch (err: any) {
      notify('error', err?.message || 'Gagal memperbarui nama keluarga.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFamily) return;
    setBusy(true);
    setFeedback(null);
    setCreatedInviteLink(null);

    try {
      const res = await familyService.createInvitation(activeFamily.id, inviteEmail, inviteRole);
      const link = `${buildAppUrl('invite')}#invitation_token=${res.raw_token}`;
      setCreatedInviteLink(link);
      setInviteEmail('');
      await loadOutgoingInvitations();
      notify('success', 'Tautan undangan berhasil dibuat (berlaku 7 hari).');
    } catch (err: any) {
      notify('error', err?.message || 'Gagal membuat undangan.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelInvite = async (invitationId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await familyService.cancelInvitation(invitationId);
      await loadOutgoingInvitations();
      notify('success', 'Undangan berhasil dibatalkan.');
    } catch (err: any) {
      notify('error', err?.message || 'Gagal membatalkan undangan.');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInboxInvite = async (invitationId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await familyService.acceptInvitationById(invitationId);
      if (res.status === 'INVITATION_EXPIRED') {
        notify('error', 'Undangan ini sudah kedaluwarsa.');
        await refreshFamilies();
        return;
      }
      await refreshProfile();
      await refreshFamilies();
      notify('success', 'Berhasil bergabung ke keluarga baru!');
    } catch (err: any) {
      notify('error', err?.message || 'Gagal menerima undangan.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateRole = async (targetUserId: string, newRole: 'admin' | 'member') => {
    if (!activeFamily) return;
    setBusy(true);
    setFeedback(null);
    try {
      await familyService.updateMemberRole(activeFamily.id, targetUserId, newRole);
      await refreshFamilies();
      notify('success', `Peran anggota berhasil diubah menjadi ${newRole}.`);
    } catch (err: any) {
      notify('error', err?.message || 'Gagal mengubah peran anggota.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveMember = (targetUserId: string) => {
    if (!activeFamily) return;
    setConfirmState({
      title: 'Keluarkan Anggota?',
      description: 'Yakin ingin mengeluarkan anggota ini dari Ruang Keluarga?',
      confirmLabel: 'Ya, Keluarkan',
      variant: 'destructive',
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          await familyService.removeMember(activeFamily.id, targetUserId);
          setConfirmState(null);
          await refreshFamilies();
          notify('success', 'Anggota berhasil dikeluarkan.');
        } catch (err: any) {
          notify('error', err?.message || 'Gagal mengeluarkan anggota.');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleTransferOwnership = (newOwnerUserId: string) => {
    if (!activeFamily) return;
    setConfirmState({
      title: 'Transfer Kepemilikan Owner?',
      description: 'PENTING: Anda akan melepas status Owner dan berubah menjadi Admin. Lanjutkan?',
      confirmLabel: 'Ya, Jadikan Owner',
      variant: 'warning',
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          await familyService.transferOwnership(activeFamily.id, newOwnerUserId);
          setConfirmState(null);
          await refreshFamilies();
          notify('success', 'Kepemilikan keluarga berhasil ditransfer secara atomik.');
        } catch (err: any) {
          notify('error', err?.message || 'Gagal transfer kepemilikan.');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleArchiveToggle = () => {
    if (!activeFamily) return;
    const actionLabel = isArchived ? 'mengaktifkan kembali' : 'mengarsipkan (mode Read-Only)';
    setConfirmState({
      title: isArchived ? 'Aktifkan Kembali Keluarga?' : 'Arsipkan Ruang Keluarga?',
      description: `Yakin ingin ${actionLabel} keluarga "${activeFamily.name}"?`,
      confirmLabel: isArchived ? 'Ya, Aktifkan' : 'Ya, Arsipkan',
      variant: 'warning',
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          if (isArchived) {
            await familyService.unarchiveFamily(activeFamily.id);
            notify('success', 'Keluarga berhasil diaktifkan kembali.');
          } else {
            await familyService.archiveFamily(activeFamily.id);
            notify('success', 'Keluarga berhasil diarsipkan (mode Read-Only).');
          }
          setConfirmState(null);
          await refreshFamilies();
        } catch (err: any) {
          notify('error', err?.message || 'Gagal mengubah status arsip keluarga.');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleLeaveFamily = () => {
    if (!activeFamily) return;
    const isSoleOwner = isOwner && members.length === 1;
    const confirmMsg = isSoleOwner
      ? `PERINGATAN PERMANEN: Anda adalah satu-satunya anggota di "${activeFamily.name}". Keluar akan mengarsipkan keluarga ini secara PERMANEN (Tombstone) dan tidak dapat dipulihkan. Lanjutkan?`
      : `Yakin ingin keluar dari keluarga "${activeFamily.name}"?`;

    setConfirmState({
      title: isSoleOwner ? 'Keluar & Arsipkan Permanen?' : 'Keluar dari Ruang Keluarga?',
      description: confirmMsg,
      confirmLabel: 'Ya, Keluar',
      variant: 'destructive',
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          const res = await familyService.leaveFamily(activeFamily.id);
          setConfirmState(null);
          await refreshProfile();
          await refreshFamilies();
          notify(
            'success',
            res.status === 'FAMILY_PERMANENTLY_ARCHIVED'
              ? 'Anda telah keluar dan keluarga diarsipkan permanen.'
              : 'Anda telah keluar dari keluarga.'
          );
        } catch (err: any) {
          notify('error', err?.message || 'Gagal keluar dari keluarga.');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFamily) return;
    setBusy(true);
    setFeedback(null);
    try {
      await familyService.createCategory(activeFamily.id, catName, catType, catIcon, catColor);
      setCatName('');
      await refreshFamilies();
      notify('success', 'Kategori baru berhasil ditambahkan.');
    } catch (err: any) {
      notify('error', err?.message || 'Gagal menambah kategori.');
    } finally {
      setBusy(false);
    }
  };

  const startEditCategory = (cat: Category) => {
    setEditingCat(cat);
    setEditCatName(cat.name);
    setEditCatIcon(cat.icon);
    setEditCatColor(cat.color);
  };

  const handleUpdateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCat) return;
    setBusy(true);
    setFeedback(null);
    try {
      await familyService.updateCategory(editingCat.id, editCatName, editCatIcon, editCatColor);
      setEditingCat(null);
      await refreshFamilies();
      notify('success', 'Kategori berhasil diperbarui.');
    } catch (err: any) {
      notify('error', err?.message || 'Gagal memperbarui kategori.');
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveCategory = (categoryId: string, name: string) => {
    setConfirmState({
      title: 'Arsipkan Kategori?',
      description: `Yakin ingin mengarsipkan kategori "${name}"?`,
      confirmLabel: 'Ya, Arsipkan',
      variant: 'destructive',
      action: async () => {
        setBusy(true);
        setFeedback(null);
        try {
          await familyService.archiveCategory(categoryId);
          setConfirmState(null);
          await refreshFamilies();
          notify('success', `Kategori "${name}" berhasil diarsipkan.`);
        } catch (err: any) {
          notify('error', err?.message || 'Gagal mengarsipkan kategori.');
        } finally {
          setBusy(false);
        }
      },
    });
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Ruang Keluarga</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {isFamilyMode
              ? 'Kelola ruang keluarga, anggota, peran (Owner, Admin, Member), undangan, dan kategori keuangan.'
              : 'Anda sedang menggunakan Mode Pribadi. Aktifkan fitur Ruang Keluarga kapan saja untuk mengelola keuangan bersama keluarga.'}
          </p>
        </div>
        {isFamilyMode && (
          <button
            type="button"
            onClick={() => setShowCreateFamily((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Ruang Keluarga Baru</span>
          </button>
        )}
      </div>

      {/* Feedback Alert */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-destructive/10 border-destructive/30 text-destructive'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Tutup notifikasi">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Create Extra Family Form (RPC create_family) */}
      {showCreateFamily && (
        <form
          onSubmit={handleCreateFamily}
          className="rounded-xl border border-primary/30 bg-primary/5 p-5 space-y-3"
        >
          <h2 className="text-sm font-semibold text-foreground">Buat Ruang Keluarga Tambahan</h2>
          <p className="text-xs text-muted-foreground">
            Keluarga baru akan dibuat terpisah lengkap dengan 14 kategori default, dan Anda menjadi Owner-nya.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              required
              minLength={2}
              maxLength={50}
              value={newFamilyName}
              onChange={(e) => setNewFamilyName(e.target.value)}
              placeholder="Contoh: Keuangan Bisnis Sampingan"
              className="flex-1 px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              {busy ? 'Membuat...' : 'Simpan Keluarga'}
            </button>
          </div>
        </form>
      )}

      {/* Pending Incoming Invitations Inbox (Dual-path accept_family_invitation_by_id) */}
      {pendingInvitations.length > 0 && (
        <div className="rounded-xl border border-primary/30 bg-card p-5 shadow-sm space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2 text-foreground">
            <Mail className="w-4 h-4 text-primary" />
            <span>Undangan Masuk untuk {user?.email}</span>
          </h2>
          <div className="space-y-2">
            {pendingInvitations.map((inv) => (
              <div
                key={inv.id}
                className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border bg-muted/30"
              >
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold text-foreground">
                    Undangan Peran: <span className="capitalize">{inv.role}</span>
                  </p>
                  <p className="text-muted-foreground">
                    Kedaluwarsa: {new Date(inv.expires_at).toLocaleDateString('id-ID')}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleAcceptInboxInvite(inv.id)}
                  className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium hover:opacity-90 disabled:opacity-50"
                >
                  Terima Undangan
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {isArchived && (
        <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center gap-3 text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <div className="text-sm">
            <span className="font-semibold">Keluarga ini berstatus Diarsipkan (Read-Only).</span> Seluruh perubahan anggota, kategori, dan undangan dibekukan hingga Owner mengaktifkannya kembali.
          </div>
        </div>
      )}

      {/* Personal Mode Activation CTA (shown when active workspace is still in personal mode) */}
      {!isFamilyMode && activeFamily && (
        <div className="rounded-2xl border border-primary/30 bg-gradient-to-br from-primary/10 via-card to-card p-6 shadow-sm space-y-5">
          <div className="flex items-start gap-3.5">
            <div className="h-11 w-11 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg font-bold text-foreground">Aktifkan Fitur Ruang Keluarga</h2>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary/15 text-primary">
                  Mode Pribadi Aktif
                </span>
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                Saat ini seluruh dompet, transaksi, anggaran, tagihan, dan hutang Anda berada di <strong>Mode Pribadi</strong>.
                Aktifkan Ruang Keluarga untuk mengundang pasangan atau anggota keluarga dengan kontrol hak akses berjenjang:
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-xl border border-border bg-card/80 p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-500">
                <Crown className="w-3.5 h-3.5" />
                <span>Owner (Kepala Keluarga)</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Akses penuh untuk melihat, mengedit, dan mengelola seluruh dompet serta catatan keuangan keluarga.
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card/80 p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-400">
                <UserCheck className="w-3.5 h-3.5" />
                <span>Admin (Pasangan / Pengelola)</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Dapat memantau semua transaksi keluarga &amp; mengedit data Admin/Member, namun tidak dapat mengubah data Owner.
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card/80 p-3.5 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                <Lock className="w-3.5 h-3.5" />
                <span>Member (Anak / Anggota)</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Memiliki dompet, transaksi, anggaran, tagihan, hutang &amp; wishlist pribadi yang terpisah dari Owner &amp; Admin.
              </p>
            </div>
          </div>

          <form onSubmit={handleEnableFamilyWorkspace} className="space-y-3 pt-1">
            <div>
              <label className="block text-xs font-medium text-foreground mb-1.5">
                Nama Ruang Keluarga
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={50}
                  value={activateFamilyName}
                  onChange={(e) => setActivateFamilyName(e.target.value)}
                  placeholder="Contoh: Keluarga Budi Santoso"
                  className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 disabled:opacity-50 shrink-0"
                >
                  <Users className="w-4 h-4" />
                  <span>{busy ? 'Mengaktifkan...' : 'Aktifkan Ruang Keluarga'}</span>
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1.5">
                Mengaktifkan ruang ini akan menjaga seluruh akun dompet dan transaksi yang sudah Anda catat tetap utuh sebagai milik Owner.
              </p>
            </div>
          </form>

          <div className="pt-3 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              Ingin tetap memisahkan keuangan pribadi dari keuangan rumah tangga?
            </span>
            <button
              type="button"
              onClick={() => setShowCreateFamily((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Ruang Keluarga Terpisah</span>
            </button>
          </div>
        </div>
      )}

      {/* Active Workspace Identity & Switcher */}
      <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
              {isFamilyMode ? 'Ruang Keluarga Aktif' : 'Ruang Pribadi Aktif'}
            </p>
            {editingFamilyName ? (
              <form onSubmit={handleRenameFamily} className="flex items-center gap-2 mt-1">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={50}
                  value={familyNameInput}
                  onChange={(e) => setFamilyNameInput(e.target.value)}
                  className="px-2.5 py-1.5 text-sm rounded-lg border border-input bg-background text-foreground"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-medium"
                >
                  Simpan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingFamilyName(false);
                    setFamilyNameInput(activeFamily?.name || '');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-border text-xs"
                >
                  Batal
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-2 mt-0.5">
                <h2 className="text-lg font-bold text-foreground">{activeFamily?.name || '-'}</h2>
                <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground capitalize">
                  {isFamilyMode ? activeRole : 'Mode Pribadi'}
                </span>
                {isAdmin && !isArchived && (
                  <button
                    type="button"
                    onClick={() => setEditingFamilyName(true)}
                    className="p-1 text-muted-foreground hover:text-foreground rounded"
                    title="Ubah Nama Ruang"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {myFamilies.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <RefreshCw className="w-3.5 h-3.5 text-muted-foreground mr-1" />
              {myFamilies.map((item) => (
                <button
                  key={item.family_id}
                  type="button"
                  onClick={() => switchFamily(item.family_id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                    item.family_id === activeFamily?.id
                      ? 'bg-primary/10 border-primary text-primary'
                      : 'bg-background border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.families?.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Members Section (Family Mode only) */}
      {isFamilyMode && (
      <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-5">
        <div className="flex items-center justify-between border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            <h2 className="text-base font-semibold text-foreground">Daftar Anggota</h2>
          </div>
          <span className="text-xs px-2.5 py-1 bg-muted text-muted-foreground rounded-full font-medium">
            {members.length} Anggota
          </span>
        </div>

        {/* Role Hierarchy Summary */}
        <div className="rounded-lg bg-muted/40 border border-border/70 p-3 flex items-start gap-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="w-4 h-4 text-primary shrink-0 mt-0.5" />
          <p>
            <strong className="text-foreground">Hierarki Akses:</strong>{' '}
            <strong>Owner</strong> memiliki akses penuh atas semua data keluarga.{' '}
            <strong>Admin</strong> dapat melihat semua data dan mengedit data Admin/Member (tidak dapat mengubah data Owner).{' '}
            <strong>Member</strong> hanya melihat dan mengelola dompet, transaksi, anggaran, tagihan, hutang &amp; wishlist pribadinya sendiri.
          </p>
        </div>

        <div className="divide-y divide-border">
          {members.map((member) => {
            const isSelf = member.user_id === user?.id;
            const memberProfile = member.profiles;

            return (
              <div key={member.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {memberProfile?.avatar_url ? (
                    <img
                      src={memberProfile.avatar_url}
                      alt={memberProfile.full_name}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-border shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-primary/15 text-primary flex items-center justify-center font-bold text-sm shrink-0">
                      {memberProfile?.full_name?.charAt(0)?.toUpperCase() || 'U'}
                    </div>
                  )}
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {memberProfile?.full_name || 'Anggota'}
                      </span>
                      {isSelf && (
                        <span className="text-[10px] bg-muted text-muted-foreground px-1.5 py-0.5 rounded">
                          Anda
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground capitalize flex items-center gap-1">
                      {member.role === 'owner' && <Crown className="w-3 h-3 text-amber-500" />}
                      {member.role}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {isOwner && !isSelf && !isArchived && (
                    <>
                      <select
                        value={member.role}
                        disabled={busy}
                        onChange={(e) =>
                          handleUpdateRole(member.user_id, e.target.value as 'admin' | 'member')
                        }
                        className="px-2 py-1 text-xs rounded-md border border-input bg-background text-foreground"
                        aria-label={`Ubah peran ${memberProfile?.full_name}`}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleTransferOwnership(member.user_id)}
                        className="text-xs text-amber-600 dark:text-amber-400 hover:underline font-medium px-2 py-1"
                      >
                        Jadikan Owner
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemoveMember(member.user_id)}
                        className="text-xs text-destructive hover:underline font-medium px-2 py-1"
                      >
                        Keluarkan
                      </button>
                    </>
                  )}
                  {isAdmin && !isOwner && member.role === 'member' && !isArchived && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRemoveMember(member.user_id)}
                      className="text-xs text-destructive hover:underline font-medium px-2 py-1"
                    >
                      Keluarkan
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      )}

      {/* Invite Member Section (Owner & Admin Only, Active Family Mode Only) */}
      {isFamilyMode && isAdmin && !isArchived && (
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-5">
          <div className="border-b border-border pb-4">
            <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
              <Mail className="w-5 h-5 text-primary" />
              <span>Undang Anggota Baru</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Buat tautan undangan sekali pakai, terikat email, dan berlaku selama 7 hari.
            </p>
          </div>

          <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="email.anggota@gmail.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
            <div>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as 'admin' | 'member')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2 px-4 bg-primary text-primary-foreground hover:opacity-90 font-medium text-sm rounded-lg transition-opacity disabled:opacity-50"
              >
                {busy ? 'Membuat...' : 'Buat Tautan'}
              </button>
            </div>
          </form>

          {createdInviteLink && (
            <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-lg space-y-2">
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Tautan Undangan (Salin sekarang — token mentah hanya tampil sekali):
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={createdInviteLink}
                  className="w-full text-xs p-2 rounded bg-background border border-emerald-500/40 text-foreground"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(createdInviteLink);
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                  }}
                  className="p-2 bg-emerald-600 text-white rounded hover:bg-emerald-700 shrink-0"
                  title="Salin Tautan"
                >
                  {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {outgoingInvitations.length > 0 && (
            <div className="pt-4 border-t border-border space-y-2">
              <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Undangan Pending ({outgoingInvitations.length})
              </h3>
              {outgoingInvitations.map((inv) => {
                const canCancel = isOwner || inv.invited_by === user?.id;
                return (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between text-xs py-2.5 px-3 bg-muted/40 rounded-lg"
                  >
                    <div>
                      <span className="font-medium text-foreground">{inv.email}</span>
                      <span className="ml-2 text-muted-foreground capitalize">({inv.role})</span>
                      <span className="ml-2 text-muted-foreground">
                        • Exp: {new Date(inv.expires_at).toLocaleDateString('id-ID')}
                      </span>
                    </div>
                    {canCancel && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleCancelInvite(inv.id)}
                        className="text-destructive hover:underline font-medium"
                      >
                        Batalkan
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Categories Management (create_category, update_category, archive_category) */}
      <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-5">
        <div className="flex items-center justify-between border-b border-border pb-4">
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-primary" />
            <h2 className="text-base font-semibold text-foreground">Kategori Keuangan ({categories.length})</h2>
          </div>
        </div>

        {/* Add New Category Form (All members on active family) */}
        {!isArchived && (
          <form onSubmit={handleCreateCategory} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pb-4 border-b border-border">
            <input
              type="text"
              required
              minLength={1}
              maxLength={50}
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nama kategori baru..."
              className="sm:col-span-4 px-3 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
            />
            <select
              value={catType}
              onChange={(e) => setCatType(e.target.value as 'income' | 'expense')}
              className="sm:col-span-2 px-2.5 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
            >
              <option value="expense">Pengeluaran</option>
              <option value="income">Pemasukan</option>
            </select>
            <select
              value={catIcon}
              onChange={(e) => setCatIcon(e.target.value)}
              className="sm:col-span-2 px-2.5 py-2 text-sm rounded-lg border border-input bg-background text-foreground"
            >
              {ICON_OPTIONS.map((ic) => (
                <option key={ic} value={ic}>{ic}</option>
              ))}
            </select>
            <div className="sm:col-span-2 flex items-center gap-2 px-2 py-1 rounded-lg border border-input bg-background">
              <input
                type="color"
                value={catColor}
                onChange={(e) => setCatColor(e.target.value)}
                className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
              />
              <span className="text-xs font-mono text-muted-foreground">{catColor}</span>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="sm:col-span-2 py-2 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              Tambah
            </button>
          </form>
        )}

        {/* Inline Edit Category Form */}
        {editingCat && (
          <form
            onSubmit={handleUpdateCategory}
            className="p-4 rounded-lg border border-primary/30 bg-primary/5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-foreground">
                Edit Kategori {editingCat.is_system ? '(Sistem — hanya ikon & warna yang dapat diubah)' : ''}
              </p>
              <button type="button" onClick={() => setEditingCat(null)}>
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                required
                disabled={editingCat.is_system}
                value={editCatName}
                onChange={(e) => setEditCatName(e.target.value)}
                className="sm:col-span-5 px-3 py-1.5 text-sm rounded-lg border border-input bg-background text-foreground disabled:opacity-60"
              />
              <select
                value={editCatIcon}
                onChange={(e) => setEditCatIcon(e.target.value)}
                className="sm:col-span-3 px-2.5 py-1.5 text-sm rounded-lg border border-input bg-background text-foreground"
              >
                {ICON_OPTIONS.map((ic) => (
                  <option key={ic} value={ic}>{ic}</option>
                ))}
              </select>
              <div className="sm:col-span-2 flex items-center gap-2 px-2 rounded-lg border border-input bg-background">
                <input
                  type="color"
                  value={editCatColor}
                  onChange={(e) => setEditCatColor(e.target.value)}
                  className="w-6 h-6 cursor-pointer border-0 bg-transparent"
                />
                <span className="text-[11px] font-mono">{editCatColor}</span>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="sm:col-span-2 py-1.5 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold"
              >
                Simpan
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="flex items-center justify-between p-3 rounded-lg border border-border bg-muted/25"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className="w-3.5 h-3.5 rounded-full shrink-0"
                  style={{ backgroundColor: cat.color }}
                />
                <div className="min-w-0">
                  <span className="text-sm font-medium text-foreground block truncate">{cat.name}</span>
                  <div className="text-[11px] text-muted-foreground capitalize">
                    {cat.type === 'income' ? 'Pemasukan' : 'Pengeluaran'}
                    {cat.is_system ? ' • Sistem' : ' • Kustom'}
                  </div>
                </div>
              </div>

              {isAdmin && !isArchived && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEditCategory(cat)}
                    className="p-1.5 text-muted-foreground hover:text-foreground rounded hover:bg-muted"
                    title="Edit Kategori"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {!cat.is_system && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleArchiveCategory(cat.id, cat.name)}
                      className="p-1.5 text-destructive hover:bg-destructive/10 rounded"
                      title="Arsipkan Kategori"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Lifecycle & Danger Zone (Family Mode only) */}
      {isFamilyMode && (
      <div className="rounded-xl border border-destructive/30 bg-card p-6 shadow-sm space-y-4">
        <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-destructive" />
          <span>Siklus Hidup &amp; Zona Berbahaya</span>
        </h2>

        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          {isOwner && (
            <button
              type="button"
              disabled={busy}
              onClick={handleArchiveToggle}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-semibold hover:bg-amber-500/20 disabled:opacity-50"
            >
              {isArchived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
              <span>{isArchived ? 'Aktifkan Kembali Keluarga' : 'Arsipkan Keluarga (Read-Only)'}</span>
            </button>
          )}

          {!isArchived && (!isOwner || members.length === 1) && (
            <button
              type="button"
              disabled={busy}
              onClick={handleLeaveFamily}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-destructive/40 bg-destructive/10 text-destructive text-xs font-semibold hover:bg-destructive/20 disabled:opacity-50"
            >
              <LogOut className="w-4 h-4" />
              <span>
                {isOwner && members.length === 1
                  ? 'Keluar & Arsipkan Permanen (Tombstone)'
                  : 'Keluar dari Keluarga'}
              </span>
            </button>
          )}

          {!isArchived && isOwner && members.length > 1 && (
            <p className="text-xs text-muted-foreground self-center">
              Sebagai Owner dengan anggota lain, Anda harus mentransfer kepemilikan terlebih dahulu sebelum keluar dari keluarga.
            </p>
          )}
        </div>
      </div>
      )}

      <ConfirmModal
        open={!!confirmState}
        onClose={() => setConfirmState(null)}
        onConfirm={() => confirmState?.action()}
        title={confirmState?.title || 'Konfirmasi'}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel || 'Ya'}
        cancelLabel="Batal"
        variant={confirmState?.variant || 'destructive'}
        busy={busy}
        busyLabel="Memproses..."
      />
    </div>
  );
};
