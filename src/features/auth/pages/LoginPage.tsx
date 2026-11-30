import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Lock, Mail, ArrowLeft } from 'lucide-react'
import { Link } from 'react-router-dom'

export function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-background">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-xl bg-primary flex items-center justify-center text-primary-foreground font-bold text-2xl shadow-md">
            M
          </div>
          <CardTitle className="text-xl">Masuk ke MyFinance</CardTitle>
          <CardDescription>
            Autentikasi dengan Email/Password atau Google OAuth.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg bg-primary/5 border border-primary/20 p-3 text-xs text-muted-foreground text-center space-y-1">
            <Badge variant="success">Phase 1 Feature</Badge>
            <p>
              Integrasi Supabase Auth (Email + Google Login) akan dihubungkan secara aktif pada Phase 1.
            </p>
          </div>

          <div className="space-y-3 opacity-60 pointer-events-none">
            <div className="space-y-1">
              <label className="text-xs font-medium">Alamat Email</label>
              <div className="relative">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <input
                  type="email"
                  disabled
                  placeholder="nama@email.com"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-input bg-background"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Kata Sandi</label>
              <div className="relative">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <input
                  type="password"
                  disabled
                  placeholder="••••••••"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-input bg-background"
                />
              </div>
            </div>
            <Button className="w-full" disabled>
              Masuk
            </Button>
          </div>

          <div className="pt-2 text-center">
            <Link to="/" className="text-xs text-primary hover:underline inline-flex items-center gap-1 font-medium">
              <ArrowLeft className="h-3 w-3" /> Kembali ke Dashboard
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
