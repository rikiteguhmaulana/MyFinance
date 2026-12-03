import { formatCurrencyIDR } from '@/lib/formatters/currency';
import { formatDateID } from '@/lib/formatters/date';
import type {
  CategoryBreakdownItem,
  PeriodComparisonMetrics,
  ReportPeriodWindow,
  ReportTransactionInput,
} from '@/lib/reports/math';
import type { Account } from '@/services/ledger.service';

export interface ReportExportPayload {
  workspaceName: string;
  generatedBy: string;
  generatedAtLabel: string;
  window: ReportPeriodWindow;
  comparison: PeriodComparisonMetrics;
  expenseCategories: CategoryBreakdownItem[];
  incomeCategories: CategoryBreakdownItem[];
  transactions: ReportTransactionInput[];
  accounts: Account[];
  netWorthSnapshot: {
    totalLiquidBalance: number;
    totalOpenReceivable: number;
    totalOpenPayable: number;
    estimatedNetWorth: number;
  };
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '""';
  let str = String(value);
  // Neutralize spreadsheet formula injection on string cells
  if (typeof value === 'string' && /^[=@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

function csvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map(escapeCsvCell).join(',');
}

/**
 * Generates an Excel-friendly UTF-8 BOM CSV string containing Executive Summary,
 * Category Breakdown, and Transaction Ledger.
 */
export function buildReportCsv(payload: ReportExportPayload): string {
  const { workspaceName, generatedBy, generatedAtLabel, window: win, comparison } = payload;
  const lines: string[] = [];

  lines.push(csvRow(['LAPORAN KEUANGAN MYFINANCE']));
  lines.push(csvRow(['Ruang Keuangan', workspaceName]));
  lines.push(csvRow(['Periode Laporan', `${win.current.label} (${win.current.startDate} s/d ${win.current.endDate})`]));
  lines.push(csvRow(['Periode Pembanding', `${win.previous.label} (${win.previous.startDate} s/d ${win.previous.endDate})`]));
  lines.push(csvRow(['Dibuat Oleh', generatedBy]));
  lines.push(csvRow(['Tanggal Ekspor', generatedAtLabel]));
  lines.push('');

  lines.push(csvRow(['RINGKASAN ARUS KAS (IDR)', 'Periode Ini', 'Periode Sebelumnya', 'Selisih']));
  lines.push(
    csvRow([
      'Total Pemasukan',
      comparison.current.totalIncome,
      comparison.previous.totalIncome,
      comparison.incomeDelta,
    ])
  );
  lines.push(
    csvRow([
      'Total Pengeluaran',
      comparison.current.totalExpense,
      comparison.previous.totalExpense,
      comparison.expenseDelta,
    ])
  );
  lines.push(
    csvRow([
      'Arus Kas Bersih',
      comparison.current.netCashFlow,
      comparison.previous.netCashFlow,
      comparison.netCashFlowDelta,
    ])
  );
  lines.push(
    csvRow([
      'Rasio Tabungan (%)',
      comparison.current.savingsRatePct !== null ? `${comparison.current.savingsRatePct}%` : '-',
      comparison.previous.savingsRatePct !== null ? `${comparison.previous.savingsRatePct}%` : '-',
      '',
    ])
  );
  lines.push(
    csvRow([
      'Volume Transfer (Non-Arus Kas)',
      comparison.current.totalTransferVolume,
      comparison.previous.totalTransferVolume,
      comparison.current.totalTransferVolume - comparison.previous.totalTransferVolume,
    ])
  );
  lines.push('');

  lines.push(csvRow(['KOMPOSISI PENGELUARAN PER KATEGORI', 'Jumlah Transaksi', 'Total (IDR)', 'Porsi (%)']));
  if (payload.expenseCategories.length === 0) {
    lines.push(csvRow(['Tidak ada pengeluaran pada periode ini', 0, 0, '0%']));
  } else {
    for (const c of payload.expenseCategories) {
      lines.push(csvRow([c.name, c.count, c.total, `${c.sharePct}%`]));
    }
  }
  lines.push('');

  lines.push(
    csvRow([
      'Tanggal',
      'Tipe',
      'Deskripsi',
      'Kategori',
      'Akun Sumber',
      'Akun Tujuan (Transfer)',
      'Dicatat Oleh',
      'Nominal (IDR)',
      'Catatan',
    ])
  );

  for (const tx of payload.transactions) {
    const typeLabel =
      tx.type === 'income' ? 'Pemasukan' : tx.type === 'expense' ? 'Pengeluaran' : 'Transfer';
    const signedAmount = tx.type === 'expense' ? -tx.amount : tx.amount;
    lines.push(
      csvRow([
        tx.transaction_date,
        typeLabel,
        tx.description,
        tx.type === 'transfer' ? 'Transfer Antar Akun' : tx.category?.name || 'Tanpa Kategori',
        tx.account?.name || '-',
        tx.destination_account?.name || '-',
        tx.creator?.full_name || '-',
        signedAmount,
        tx.notes || '',
      ])
    );
  }

  // UTF-8 BOM ensures Microsoft Excel renders Indonesian characters properly
  return '\uFEFF' + lines.join('\r\n');
}

export function downloadReportCsv(payload: ReportExportPayload): void {
  const csv = buildReportCsv(payload);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const slug = `${payload.window.current.startDate}_${payload.window.current.endDate}`;
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `MyFinance_Laporan_${slug}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeHtml(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a clean print-ready A4 PDF statement in a dedicated print window.
 */
export function exportReportPdf(payload: ReportExportPayload): boolean {
  const win = window.open('', '_blank', 'width=960,height=760');
  if (!win) {
    return false;
  }

  const {
    workspaceName,
    generatedBy,
    generatedAtLabel,
    window: periodWin,
    comparison,
    expenseCategories,
    accounts,
    transactions,
    netWorthSnapshot,
  } = payload;

  const categoryRows =
    expenseCategories.length === 0
      ? '<tr><td colspan="4" style="text-align:center;color:#64748b;">Tidak ada pengeluaran pada periode ini.</td></tr>'
      : expenseCategories
          .map(
            (c) => `
          <tr>
            <td><span style="display:inline-block;width:9px;height:9px;border-radius:999px;background:${escapeHtml(c.color)};margin-right:6px;"></span>${escapeHtml(c.name)}</td>
            <td style="text-align:right;">${c.count}</td>
            <td style="text-align:right;font-weight:600;">${escapeHtml(formatCurrencyIDR(c.total))}</td>
            <td style="text-align:right;">${c.sharePct}%</td>
          </tr>`
          )
          .join('');

  const accountRows =
    accounts.length === 0
      ? '<tr><td colspan="3" style="text-align:center;color:#64748b;">Belum ada akun aktif.</td></tr>'
      : accounts
          .map(
            (a) => `
          <tr>
            <td>${escapeHtml(a.name)}</td>
            <td style="text-transform:capitalize;">${escapeHtml(a.type)}</td>
            <td style="text-align:right;font-weight:600;">${escapeHtml(formatCurrencyIDR(a.current_balance))}</td>
          </tr>`
          )
          .join('');

  const txRows =
    transactions.length === 0
      ? '<tr><td colspan="5" style="text-align:center;color:#64748b;">Tidak ada transaksi pada periode ini.</td></tr>'
      : transactions
          .slice(0, 150)
          .map((tx) => {
            const typeLabel =
              tx.type === 'income' ? 'Pemasukan' : tx.type === 'expense' ? 'Pengeluaran' : 'Transfer';
            const color =
              tx.type === 'income' ? '#059669' : tx.type === 'expense' ? '#dc2626' : '#2563eb';
            const sign = tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : '';
            const detail =
              tx.type === 'transfer'
                ? `${tx.account?.name || '-'} → ${tx.destination_account?.name || '-'}`
                : `${tx.category?.name || 'Tanpa Kategori'} • ${tx.account?.name || '-'}`;
            return `
              <tr>
                <td style="white-space:nowrap;">${escapeHtml(formatDateID(tx.transaction_date))}</td>
                <td>${escapeHtml(tx.description)}</td>
                <td>${escapeHtml(detail)}</td>
                <td>${typeLabel}</td>
                <td style="text-align:right;font-weight:600;color:${color};white-space:nowrap;">${sign}${escapeHtml(formatCurrencyIDR(tx.amount))}</td>
              </tr>`;
          })
          .join('');

  const truncatedNotice =
    transactions.length > 150
      ? `<p style="font-size:11px;color:#64748b;margin-top:6px;">Menampilkan 150 transaksi terbaru dari total ${transactions.length} transaksi. Gunakan Export CSV untuk mengunduh seluruh baris data.</p>`
      : '';

  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Laporan Keuangan — ${escapeHtml(workspaceName)} (${escapeHtml(periodWin.current.label)})</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 28px;
      font-size: 12px;
      line-height: 1.5;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #10b981;
      padding-bottom: 14px;
      margin-bottom: 20px;
    }
    .brand { font-size: 20px; font-weight: 800; color: #0f172a; margin: 0; }
    .brand span { color: #10b981; }
    .meta { text-align: right; font-size: 11px; color: #475569; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin-bottom: 20px;
    }
    .kpi {
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 12px;
      background: #f8fafc;
    }
    .kpi-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b; }
    .kpi-val { font-size: 16px; font-weight: 700; margin-top: 4px; }
    .kpi-sub { font-size: 10px; color: #64748b; margin-top: 2px; }
    h2 {
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #334155;
      margin: 20px 0 8px;
      border-left: 3px solid #10b981;
      padding-left: 8px;
    }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 8px; text-align: left; font-size: 11px; }
    th { background: #f1f5f9; font-weight: 600; color: #334155; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
    .footer {
      margin-top: 24px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      font-size: 10px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
    @media print {
      body { padding: 12px; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <p class="brand">My<span>Finance</span> — Laporan Keuangan</p>
      <p style="margin:4px 0 0;color:#475569;"><strong>${escapeHtml(workspaceName)}</strong> • Periode: <strong>${escapeHtml(periodWin.current.label)}</strong></p>
    </div>
    <div class="meta">
      <div>Dibuat oleh: ${escapeHtml(generatedBy)}</div>
      <div>Dicetak: ${escapeHtml(generatedAtLabel)}</div>
      <div>Pembanding: ${escapeHtml(periodWin.previous.label)}</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">Total Pemasukan</div>
      <div class="kpi-val" style="color:#059669;">${escapeHtml(formatCurrencyIDR(comparison.current.totalIncome))}</div>
      <div class="kpi-sub">Lalu: ${escapeHtml(formatCurrencyIDR(comparison.previous.totalIncome))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Total Pengeluaran</div>
      <div class="kpi-val" style="color:#dc2626;">${escapeHtml(formatCurrencyIDR(comparison.current.totalExpense))}</div>
      <div class="kpi-sub">Lalu: ${escapeHtml(formatCurrencyIDR(comparison.previous.totalExpense))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Arus Kas Bersih</div>
      <div class="kpi-val" style="color:${comparison.current.netCashFlow >= 0 ? '#059669' : '#dc2626'};">${comparison.current.netCashFlow >= 0 ? '+' : ''}${escapeHtml(formatCurrencyIDR(comparison.current.netCashFlow))}</div>
      <div class="kpi-sub">Transfer non-arus kas: ${escapeHtml(formatCurrencyIDR(comparison.current.totalTransferVolume))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Rasio Tabungan</div>
      <div class="kpi-val">${comparison.current.savingsRatePct !== null ? `${comparison.current.savingsRatePct}%` : '—'}</div>
      <div class="kpi-sub">Estimasi Net Worth: ${escapeHtml(formatCurrencyIDR(netWorthSnapshot.estimatedNetWorth))}</div>
    </div>
  </div>

  <div class="two-col">
    <div>
      <h2>Komposisi Pengeluaran per Kategori</h2>
      <table>
        <thead>
          <tr><th>Kategori</th><th style="text-align:right;">Tx</th><th style="text-align:right;">Total</th><th style="text-align:right;">Porsi</th></tr>
        </thead>
        <tbody>${categoryRows}</tbody>
      </table>
    </div>
    <div>
      <h2>Saldo Akun &amp; Posisi Kekayaan</h2>
      <table>
        <thead>
          <tr><th>Akun</th><th>Tipe</th><th style="text-align:right;">Saldo Saat Ini</th></tr>
        </thead>
        <tbody>${accountRows}</tbody>
      </table>
      <div style="font-size:11px;color:#475569;">
        Likuid: <strong>${escapeHtml(formatCurrencyIDR(netWorthSnapshot.totalLiquidBalance))}</strong> •
        Piutang: <strong>${escapeHtml(formatCurrencyIDR(netWorthSnapshot.totalOpenReceivable))}</strong> •
        Hutang: <strong>${escapeHtml(formatCurrencyIDR(netWorthSnapshot.totalOpenPayable))}</strong>
      </div>
    </div>
  </div>

  <h2>Rincian Transaksi Periode ${escapeHtml(periodWin.current.label)}</h2>
  <table>
    <thead>
      <tr><th>Tanggal</th><th>Deskripsi</th><th>Kategori / Jalur</th><th>Tipe</th><th style="text-align:right;">Nominal</th></tr>
    </thead>
    <tbody>${txRows}</tbody>
  </table>
  ${truncatedNotice}

  <div class="footer">
    <span>MyFinance — Personal &amp; Family Financial Management</span>
    <span>Aturan Akuntansi: Transfer, alokasi tabungan, dan pokok hutang dikecualikan dari arus kas operasional.</span>
  </div>

  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 250);
    };
  </script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
