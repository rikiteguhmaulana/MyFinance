import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PieChart, PlusCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function BudgetsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Anggaran & Batas Kategori</h2>
          <p className="text-sm text-muted-foreground">
            Kendalikan pengeluaran bulanan dengan peringatan ambang batas (80%, 100%, &gt;100%).
          </p>
        </div>
        <Button variant="primary" disabled className="gap-2">
          <PlusCircle className="h-4 w-4" />
          Buat Anggaran (Phase 3)
        </Button>
      </div>

      <Card className="text-center py-12 border-dashed">
        <CardContent className="space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <PieChart className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-lg">Belum Ada Anggaran Aktif</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Perencanaan anggaran per periode dan kategori akan diimplementasikan pada Phase 3.
            </p>
          </div>
          <div className="flex justify-center gap-2 pt-2">
            <Badge variant="success">&lt;80% Aman</Badge>
            <Badge variant="warning">80% Waspada</Badge>
            <Badge variant="destructive">&gt;100% Melebihi</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
