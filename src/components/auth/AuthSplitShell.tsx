import React from 'react'
import { AuthShowcase } from './AuthShowcase'
import { AuthCard, type AuthMode } from './AuthCard'
import { BrandLogo } from '@/components/ui/brand-logo'
import { Wallet, Users, PieChart, BarChart3 } from 'lucide-react'

interface AuthSplitShellProps {
  initialMode: AuthMode
}

const MOBILE_PILLS = [
  { icon: Wallet, label: 'Personal Finance' },
  { icon: Users, label: 'Family Finance' },
  { icon: PieChart, label: 'Smart Budgeting' },
  { icon: BarChart3, label: 'Financial Overview' },
]

export const AuthSplitShell: React.FC<AuthSplitShellProps> = ({ initialMode }) => {
  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden w-full overflow-x-hidden bg-[#070C16] text-slate-100 flex flex-col lg:grid lg:grid-cols-[1.15fr_0.85fr] xl:grid-cols-[1.2fr_0.8fr]">
      {/* Left Branding & Information Section (Desktop & Large Tablet) */}
      <section className="hidden lg:block h-full overflow-hidden bg-gradient-to-br from-[#0A1324] via-[#0D1A2F] to-[#08101E] border-r border-slate-800/80">
        <AuthShowcase />
      </section>

      {/* Right Authentication Panel Section */}
      <section className="relative flex-1 flex flex-col items-center justify-between px-4 py-5 sm:px-8 sm:py-6 lg:h-full lg:overflow-y-auto lg:no-scrollbar lg:justify-center lg:py-4 lg:px-8 xl:px-12 bg-[#070C16]">
        {/* Subtle ambient glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-1/4 h-56 w-56 rounded-full bg-emerald-500/[0.06] blur-3xl"
        />

        {/* Compact Mobile / Small Tablet Header */}
        <div className="relative z-10 w-full max-w-[440px] mb-4 lg:hidden space-y-2">
          <div className="flex items-center gap-2.5">
            <BrandLogo className="h-8 w-8 rounded-xl shadow-md shadow-emerald-500/20" />
            <div className="flex flex-col gap-0.5">
              <span className="font-bold text-sm tracking-tight text-white block leading-none">
                MyFinance
              </span>
              <span className="text-[11px] text-slate-400 font-medium block leading-none">
                Personal &amp; Family Finance
              </span>
            </div>
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white leading-snug">
              Kelola Keuangan Lebih Cerdas,{' '}
              <span className="text-emerald-400">Mulai dari Sekarang.</span>
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Kelola keuangan pribadi maupun keluarga dalam satu platform modern.
            </p>
          </div>
        </div>

        {/* Floating Authentication Card (420–448px ideal width on desktop) */}
        <div className="relative z-10 w-full max-w-[440px] my-auto">
          <AuthCard initialMode={initialMode} />
        </div>

        {/* Compact Mobile Feature Pills + Tagline below form */}
        <div className="relative z-10 w-full max-w-[440px] mt-5 pt-4 border-t border-slate-800/70 lg:hidden space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            {MOBILE_PILLS.map((pill) => {
              const Icon = pill.icon
              return (
                <div
                  key={pill.label}
                  className="flex items-center gap-2 rounded-lg border border-slate-800/80 bg-slate-900/50 px-2.5 py-1.5 text-[11px] text-slate-300"
                >
                  <Icon className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">{pill.label}</span>
                </div>
              )
            })}
          </div>
          <p className="text-center text-[11px] text-slate-500">
            One Platform, Better Financial Decisions.
          </p>
        </div>
      </section>
    </div>
  )
}
