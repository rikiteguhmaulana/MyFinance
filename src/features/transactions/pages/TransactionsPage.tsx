import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ArrowLeftRight, PlusCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function TransactionsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Transaksi & Mutasi</h2>
          <p className="text-sm text-muted-foreground">
            Pencatatan pemasukan, pengeluaran, dan transfer atomik antar akun.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" disabled className="gap-2">
            Transfer Antar Akun
          </Button>
          <Button variant="primary" disabled className="gap-2">
            <PlusCircle className="h-4 w-4" />
            Catat Transaksi
          </Button>
        </div>
      </div>

      <Card className="text-center py-12 border-dashed">
        <CardContent className="space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <ArrowLeftRight className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-lg">Belum Ada Transaksi</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Seluruh transaksi pemasukan, pengeluaran, dan transfer atomik 2-leg akan dicatat pada Phase 2.
            </p>
          </div>
          <div className="flex justify-center gap-2 pt-2">
            <Badge variant="success">Income</Badge>
            <Badge variant="destructive">Expense</Badge>
            <Badge variant="secondary">Transfer (Non-Flow)</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
