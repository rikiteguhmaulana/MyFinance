import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { BarChart3, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function ReportsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Laporan & Analitik Keuangan</h2>
          <p className="text-sm text-muted-foreground">
            Analisis arus kas harian, mingguan, bulanan, tahunan, serta perbandingan periode.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" disabled className="gap-2">
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button variant="outline" disabled className="gap-2">
            <Download className="h-4 w-4" />
            Export PDF
          </Button>
        </div>
      </div>

      <Card className="text-center py-12 border-dashed">
        <CardContent className="space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <BarChart3 className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-lg">Laporan Siap Dihasilkan</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Perhitungan analitik dan fitur ekspor akan diimplementasikan pada Phase 7 berbasis data transaksi riil.
            </p>
          </div>
          <div className="flex justify-center gap-2 pt-2">
            <Badge variant="outline">Harian</Badge>
            <Badge variant="outline">Mingguan</Badge>
            <Badge variant="outline">Bulanan</Badge>
            <Badge variant="outline">Tahunan</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
