import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { HandCoins, PlusCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function DebtsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Hutang & Piutang</h2>
          <p className="text-sm text-muted-foreground">
            Pencatatan kewajiban bayar (payable) dan hak tagih (receivable) dengan pemisahan pokok dari arus kas operasional.
          </p>
        </div>
        <Button variant="primary" disabled className="gap-2">
          <PlusCircle className="h-4 w-4" />
          Catat Hutang/Piutang (Phase 6)
        </Button>
      </div>

      <Card className="text-center py-12 border-dashed">
        <CardContent className="space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <HandCoins className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-lg">Belum Ada Hutang atau Piutang</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Fitur pelunasan bertahap dan pelacakan pihak lawan (counterparty) akan diaktifkan pada Phase 6.
            </p>
          </div>
          <div className="flex justify-center gap-2 pt-2">
            <Badge variant="destructive">Hutang (Payable)</Badge>
            <Badge variant="success">Piutang (Receivable)</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
