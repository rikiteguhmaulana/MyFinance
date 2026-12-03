import { supabase } from '@/lib/supabase/client';
import {
  createSignedBackupEnvelope,
  type BackupCounts,
  type BackupDataPayload,
  type MyFinanceBackupEnvelope,
} from '@/lib/backup/schema';
import { getTodayJakartaString } from '@/lib/formatters/date';

interface RawExportRpcResponse {
  workspace: {
    id: string;
    name: string;
    currency: string;
    workspace_mode?: 'personal' | 'family';
  };
  data: BackupDataPayload;
}

export interface RestoreRpcResponse {
  status: string;
  family_id: string;
  counts: BackupCounts;
}

function slugifyWorkspaceName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'myfinance'
  );
}

export const backupService = {
  /**
   * Fetches complete workspace snapshot via SECURITY DEFINER RPC (Owner-only)
   * and builds a SHA-256 signed JSON envelope ready for download.
   */
  async exportWorkspaceBackup(
    familyId: string,
    exportedBy: string
  ): Promise<MyFinanceBackupEnvelope> {
    const { data, error } = await supabase.rpc('export_family_backup', {
      p_family_id: familyId,
    });
    if (error) throw error;

    const raw = data as unknown as RawExportRpcResponse;
    return createSignedBackupEnvelope({
      exportedBy,
      workspace: raw.workspace,
      data: raw.data,
    });
  },

  /**
   * Triggers browser download of the signed JSON backup file.
   */
  downloadBackupFile(envelope: MyFinanceBackupEnvelope): string {
    const today = getTodayJakartaString();
    const slug = slugifyWorkspaceName(envelope.workspace.name);
    const filename = `MyFinance_Backup_${slug}_${today}.json`;

    const jsonStr = JSON.stringify(envelope, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return filename;
  },

  /**
   * Executes atomic full-replace restore via PostgreSQL RPC (Owner-only, active workspace).
   */
  async restoreWorkspaceBackup(
    familyId: string,
    backup: MyFinanceBackupEnvelope
  ): Promise<RestoreRpcResponse> {
    const { data, error } = await supabase.rpc('restore_family_backup', {
      p_family_id: familyId,
      p_backup_data: backup.data as any,
    });
    if (error) throw error;
    return data as unknown as RestoreRpcResponse;
  },
};
