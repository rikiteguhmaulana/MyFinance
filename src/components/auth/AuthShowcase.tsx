import React from 'react'
import {
  Wallet,
  Users,
  PieChart,
  BarChart3,
  TrendingUp,
  ArrowUpRight,
  ArrowDownRight,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'

const FEATURES = [
  {
    icon: Wallet,
    title: 'Personal Finance',
    description: 'Kelola keuangan pribadi dengan lebih terstruktur.',
  },
  {
    icon: Users,
    title: 'Family Finance',
    description: 'Atur dan pantau keuangan bersama keluarga.',
  },
  {
    icon: PieChart,
    title: 'Smart Budgeting',
    description: 'Rencanakan anggaran dan kendalikan pengeluaran.',
  },
  {
    icon: BarChart3,
    title: 'Financial Overview',
    description: 'Pantau kondisi keuangan lewat ringkasan & visualisasi.',
  },
] as const

const MOCK_BARS = [
  { label: 'Jul', income: 68, expense: 42 },
  { label: 'Agu', income: 76, expense: 48 },
  { label: 'Sep', income: 72, expense: 44 },
  { label: 'Okt', income: 85, expense: 52 },
  { label: 'Nov', income: 82, expense: 47 },
  { label: 'Des', income: 94, expense: 50 },
]

export const AuthShowcase: React.FC = () => {
  return (
    <div className="relative flex flex-col justify-between h-full px-7 py-5 xl:px-12 xl:py-6 overflow-hidden">
      {/* Subtle ambient background accents */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-6 right-0 h-64 w-64 rounded-full bg-sky-500/10 blur-3xl"
      />

      {/* Top Brand Header */}
      <div className="relative z-10 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-slate-950 font-extrabold text-base shadow-lg shadow-emerald-500/20">
            M
          </div>
          <div>
            <span className="font-bold text-base tracking-tight text-white block leading-tight">
              MyFinance
            </span>
            <span className="text-[11px] text-slate-400 font-medium">
              Personal &amp; Family Finance
            </span>
          </div>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
          <Sparkles className="h-3 w-3" />
          <span>Personal &amp; Keluarga</span>
        </div>
      </div>

      {/* Center Hero Copy + Compact Dashboard Mockup + 4 Feature Highlights */}
      <div className="relative z-10 my-auto py-3 space-y-3.5 max-w-xl">
        {/* Headline & Description */}
        <div className="space-y-1.5">
          <h1 className="text-2xl xl:text-[1.9rem] font-bold tracking-tight text-white leading-[1.15]">
            Kelola Keuangan Lebih Cerdas,{' '}
            <span className="text-emerald-400">Mulai dari Sekarang.</span>
          </h1>
          <p className="text-xs xl:text-[13px] text-slate-300/90 leading-relaxed">
            MyFinance membantu Anda mengelola keuangan pribadi maupun keluarga dalam satu tempat.
            Pantau pemasukan, kendalikan pengeluaran, susun anggaran, dan bangun kebiasaan finansial
            yang lebih baik.
          </p>
        </div>

        {/* Compact Illustrative Dashboard Mockup Card */}
        <div
          aria-label="Ilustrasi tampilan dashboard MyFinance"
          className="rounded-xl border border-slate-700/60 bg-[#0E1729]/85 backdrop-blur-md p-3 xl:p-3.5 shadow-xl shadow-black/35 space-y-2.5"
        >
          {/* Mockup Top Bar */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                <TrendingUp className="h-2.5 w-2.5" />
                Ilustrasi Dashboard
              </span>
              <span className="text-[10px] text-slate-400">Mode Pribadi &amp; Keluarga</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
              <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            </div>
          </div>

          {/* Mockup Metric Row */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-slate-700/50 bg-slate-900/70 px-2.5 py-2">
              <p className="text-[10px] text-slate-400 font-medium">Ringkasan Saldo</p>
              <div className="mt-1 h-2 w-14 rounded-full bg-slate-200/85" />
              <p className="mt-1 text-[9px] text-emerald-400 font-medium">Multi-Rekening</p>
            </div>

            <div className="rounded-lg border border-slate-700/50 bg-slate-900/70 px-2.5 py-2">
              <p className="text-[10px] text-slate-400 font-medium flex items-center gap-1">
                <ArrowUpRight className="h-2.5 w-2.5 text-emerald-400" />
                Pemasukan
              </p>
              <div className="mt-1 h-2 w-12 rounded-full bg-emerald-400/70" />
              <p className="mt-1 text-[9px] text-slate-400">Terkategori</p>
            </div>

            <div className="rounded-lg border border-slate-700/50 bg-slate-900/70 px-2.5 py-2">
              <p className="text-[10px] text-slate-400 font-medium flex items-center gap-1">
                <ArrowDownRight className="h-2.5 w-2.5 text-rose-400" />
                Pengeluaran
              </p>
              <div className="mt-1 h-2 w-10 rounded-full bg-rose-400/70" />
              <p className="mt-1 text-[9px] text-slate-400">Terkontrol</p>
            </div>
          </div>

          {/* Mockup Cashflow Chart + Budget Progress */}
          <div className="grid grid-cols-12 gap-2.5 items-stretch">
            {/* Mini Cashflow Bars */}
            <div className="col-span-7 rounded-lg border border-slate-700/40 bg-slate-900/55 px-2.5 py-2">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-semibold text-slate-300">Arus Kas Bulanan</span>
                <div className="flex items-center gap-2 text-[9px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    Masuk
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                    Keluar
                  </span>
                </div>
              </div>
              <div className="h-12 flex items-end justify-between gap-1.5 px-1">
                {MOCK_BARS.map((bar) => (
                  <div key={bar.label} className="flex-1 flex flex-col items-center gap-0.5">
                    <div className="w-full h-9 flex items-end justify-center gap-0.5">
                      <div
                        className="w-1.5 rounded-t bg-emerald-400/80"
                        style={{ height: `${bar.income}%` }}
                      />
                      <div
                        className="w-1.5 rounded-t bg-sky-400/65"
                        style={{ height: `${bar.expense}%` }}
                      />
                    </div>
                    <span className="text-[8px] text-slate-500 leading-none">{bar.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Mini Budget Progress */}
            <div className="col-span-5 rounded-lg border border-slate-700/40 bg-slate-900/55 px-2.5 py-2 flex flex-col justify-between">
              <span className="text-[10px] font-semibold text-slate-300 block">
                Ringkasan Anggaran
              </span>
              <div className="space-y-1">
                <div className="flex justify-between text-[9px] text-slate-400">
                  <span>Kebutuhan</span>
                  <span className="text-emerald-400 font-medium">Aman</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full w-[62%] rounded-full bg-emerald-400" />
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[9px] text-slate-400">
                  <span>Tabungan</span>
                  <span className="text-sky-400 font-medium">On Track</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full w-[78%] rounded-full bg-sky-400" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 4 Highlighted Features (Compact 2x2 Grid) */}
        <div className="grid grid-cols-2 gap-2">
          {FEATURES.map((item) => {
            const Icon = item.icon
            return (
              <div
                key={item.title}
                className="flex items-start gap-2.5 rounded-xl border border-slate-800/80 bg-slate-900/45 px-2.5 py-2 transition-colors hover:border-slate-700/80"
              >
                <div className="h-7 w-7 rounded-lg bg-emerald-500/12 border border-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[11px] font-semibold text-slate-100 leading-tight">
                    {item.title}
                  </h3>
                  <p className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                    {item.description}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Bottom Tagline */}
      <div className="relative z-10 flex items-center justify-between gap-4 border-t border-slate-800/80 pt-3 text-[11px] text-slate-400 shrink-0">
        <span className="font-medium text-slate-300">
          One Platform, Better Financial Decisions.
        </span>
        <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 shrink-0">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          <span>Terenkripsi &amp; Aman</span>
        </span>
      </div>
    </div>
  )
}
