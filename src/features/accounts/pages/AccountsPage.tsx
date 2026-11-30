import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Wallet, PlusCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function AccountsPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">Daftar Akun Keuangan</h2>
          <p className="text-sm text-muted-foreground">
            Kelola rekening bank, e-wallet, uang tunai (cash), dan instrumen lainnya.
          </p>
        </div>
        <Button variant="primary" disabled className="gap-2">
          <PlusCircle className="h-4 w-4" />
          Tambah Akun (Phase 2)
        </Button>
      </div>

      <Card className="text-center py-12 border-dashed">
        <CardContent className="space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <Wallet className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-lg">Belum Ada Akun Terhubung</h3>
            <p className="text-sm text-muted-foreground max-w-sm mx-auto">
              Fitur CRUD akun bank, e-wallet, dan saldo awal akan diaktifkan pada Phase 2 setelah migrasi Supabase siap.
            </p>
          </div>
          <div className="flex justify-center gap-2 pt-2">
            <Badge variant="outline">Bank</Badge>
            <Badge variant="outline">E-Wallet</Badge>
            <Badge variant="outline">Cash</Badge>
            <Badge variant="outline">Lainnya</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
