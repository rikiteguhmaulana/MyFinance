import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { CalendarClock, PlusCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function BillsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Tagihan & Pengingat</h2>
          <p className="text-sm text-muted-foreground">
            Jadwal tagihan berkala (listrik, wifi, sewa, asuransi) dengan jendela pengingat H-7, H-3, H-1, dan Hari H.
          </p>
        </div>
        <Button variant="primary" disabled className="gap-2">
          <PlusCircle className="h-4 w-4" />
          Tambah Tagihan (Phase 5)
        </Button>
      </div>

      <Card className="text-center py-12 border-dashed">
        <CardContent className="space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <CalendarClock className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-lg">Belum Ada Tagihan Terjadwal</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Manajemen tagihan rutin dan pelunasan parsial/penuh akan diaktifkan pada Phase 5.
            </p>
          </div>
          <div className="flex justify-center gap-2 pt-2">
            <Badge variant="outline">Unpaid</Badge>
            <Badge variant="warning">Partially Paid</Badge>
            <Badge variant="success">Paid</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
