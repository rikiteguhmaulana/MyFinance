import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  Wallet,
  ArrowUpRight,
  ArrowDownRight,
  ShieldCheck,
  Database,
  Calendar,
  CheckCircle2,
} from 'lucide-react'
import { getTodayJakartaString, formatDateID } from '@/lib/formatters/date'
import { formatCurrencyIDR } from '@/lib/formatters/currency'

export function DashboardPage() {
  const todayJakarta = getTodayJakartaString()

  return (
    <div className="space-y-6">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold tracking-tight">Dashboard MyFinance</h2>
            <Badge variant="success">Phase 0: Foundation Ready</Badge>
          </div>
          <p className="text-sm text-muted-foreground flex items-center gap-1.5 mt-1">
            <Calendar className="h-4 w-4" />
            Zona Waktu: Asia/Jakarta ({formatDateID(todayJakarta)})
          </p>
        </div>
      </div>

      {/* Summary KPI Cards Placeholder with Clean Empty States (No Mock Data) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Saldo Likuid</CardTitle>
            <Wallet className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrencyIDR(0)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              Menunggu koneksi database pada Phase 1
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Pemasukan Periode</CardTitle>
            <ArrowUpRight className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrencyIDR(0)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              0 transaksi tercatat
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Pengeluaran Periode</CardTitle>
            <ArrowDownRight className="h-4 w-4 text-rose-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrencyIDR(0)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              0 transaksi tercatat
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Arus Kas Bersih</CardTitle>
            <ShieldCheck className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrencyIDR(0)}</div>
            <p className="text-xs text-muted-foreground mt-1">
              Pemasukan - Pengeluaran operasional
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Architecture & Phase 0 Status Card */}
      <Card className="border-primary/20 bg-primary/[0.02]">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Database className="h-5 w-5 text-primary" />
            Status Fondasi Arsitektur (Phase 0)
          </CardTitle>
          <CardDescription>
            Scaffold frontend lokal, routing modular, UI responsif, dan konfigurasi PWA telah selesai diinisialisasi.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2 text-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>React 19 + Vite 6 + TypeScript Strict Mode</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>Tailwind CSS + shadcn/ui Design Tokens</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>PWA Manifest, Service Worker & Offline Safety</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>Tema Terang, Gelap, dan Sinkronisasi Sistem</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>Format Mata Uang Rupiah (IDR) & Zona Waktu Jakarta</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>Struktur Fitur Terisolasi (Auth, Ledger, Bills, Debts, Budgets)</span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
