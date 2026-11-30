import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { Button } from '@/components/ui/button'
import { Settings, Shield, HardDriveDownload, HardDriveUpload, CheckCircle } from 'lucide-react'

export function SettingsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Pengaturan Aplikasi</h2>
        <p className="text-sm text-muted-foreground">
          Konfigurasi tampilan, preferensi profil, dan cadangan data (backup &amp; restore).
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Appearance Settings */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Settings className="h-4 w-4 text-primary" />
              Tampilan &amp; Tema
            </CardTitle>
            <CardDescription>
              Pilih mode tema yang nyaman untuk mata Anda.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">Tema Antarmuka</p>
                <p className="text-xs text-muted-foreground">Terang, Gelap, atau Otomatis (Sistem)</p>
              </div>
              <ThemeToggle />
            </div>
          </CardContent>
        </Card>

        {/* Security & System Info */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary" />
              Sistem &amp; Keamanan
            </CardTitle>
            <CardDescription>
              Konfigurasi regional dan kepatuhan arsitektur.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Versi Aplikasi</span>
              <Badge variant="outline">v1.0.0 (Phase 0)</Badge>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Mata Uang Utama</span>
              <span className="font-semibold">IDR (Indonesian Rupiah)</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-border/50">
              <span className="text-muted-foreground">Zona Waktu</span>
              <span className="font-semibold">Asia/Jakarta (WIB)</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Row Level Security</span>
              <span className="text-emerald-500 font-medium flex items-center gap-1">
                <CheckCircle className="h-3.5 w-3.5" /> Enforced di Database
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Backup & Restore Policy (Phase 8) */}
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <HardDriveDownload className="h-4 w-4 text-primary" />
              Cadangan &amp; Pemulihan Data (Backup &amp; Restore)
            </CardTitle>
            <CardDescription>
              Kebijakan v1.0 menggunakan metode Full Replace (Overwrite) yang tervalidasi dan aman.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg bg-muted/40 p-4 text-xs text-muted-foreground leading-relaxed space-y-1">
              <p className="font-semibold text-foreground">Ketentuan Keamanan Restore v1.0:</p>
              <ul className="list-disc list-inside space-y-0.5">
                <li>Validasi skema dan checksum file backup sebelum eksekusi.</li>
                <li>Konfirmasi teks eksplisit untuk mencegah penghapusan tidak disengaja.</li>
                <li>Operasi restore berjalan atomik untuk mencegah data dalam kondisi setengah terhapus.</li>
              </ul>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" disabled className="gap-2">
                <HardDriveDownload className="h-4 w-4" />
                Unduh Backup JSON (Phase 8)
              </Button>
              <Button variant="outline" disabled className="gap-2">
                <HardDriveUpload className="h-4 w-4" />
                Pulihkan Data (Phase 8)
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
