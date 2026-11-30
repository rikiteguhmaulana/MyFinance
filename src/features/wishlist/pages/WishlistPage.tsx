import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Sparkles, PlusCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function WishlistPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Wishlist & Target Tabungan</h2>
          <p className="text-sm text-muted-foreground">
            Alokasi perencanaan tujuan finansial tanpa mengurangi saldo rekening riil sebelum waktu pembelian.
          </p>
        </div>
        <Button variant="primary" disabled className="gap-2">
          <PlusCircle className="h-4 w-4" />
          Target Baru (Phase 4)
        </Button>
      </div>

      <Card className="text-center py-12 border-dashed">
        <CardContent className="space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <Sparkles className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-lg">Belum Ada Target Finansial</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Perencanaan target tabungan, estimasi kontribusi bulanan, dan progres alokasi hadir pada Phase 4.
            </p>
          </div>
          <div className="flex justify-center gap-2 pt-2">
            <Badge variant="outline">Pembelian</Badge>
            <Badge variant="outline">Dana Darurat</Badge>
            <Badge variant="outline">Tabungan Impian</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
