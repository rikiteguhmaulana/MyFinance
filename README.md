# MyFinance — Personal Finance Management (PWA)

Aplikasi *Personal Finance Management* (PFM) berbasis Progressive Web App (PWA) dengan pencatatan keuangan akurat, transfer atomik antar akun, pelacakan tagihan, hutang/piutang, anggaran, dan analitik arus kas.

## 🚀 Fitur Utama & Arsitektur (Phase 0 Foundation)

- **Frontend Core:** React 19, TypeScript (Strict Mode), Vite 6.
- **Styling & UI:** Tailwind CSS, shadcn/ui design tokens, Lucide Icons.
- **Theme:** Dukungan tema Terang (*Light*), Gelap (*Dark*), dan Sinkronisasi Sistem (*System*).
- **Format Regional:** Mata uang Rupiah (`IDR`) dan Zona Waktu `Asia/Jakarta`.
- **State Management & Routing:** TanStack Query v5, Zustand, React Router v7.
- **PWA & Offline Safety:** Service Worker via Workbox dengan isolasi ketat (Network-Only untuk API Supabase untuk mematuhi integritas data finansial).
- **Database & Auth (Disiapkan untuk Phase 1):** Supabase PostgreSQL dengan Row Level Security (RLS) dan Supabase Auth.

---

## 🛠️ Prasyarat

- **Node.js:** Versi `>= 20.x` (Direkomendasikan Node.js LTS).
- **npm:** Versi `>= 10.x`.

---

## 📦 Instalasi & Menjalankan Proyek

### 1. Kloning & Masuk ke Direktori Proyek
```bash
git clone https://github.com/rikitriputra/MyFinance.git
cd MyFinance
```

### 2. Salin Konfigurasi Environment
```bash
cp .env.example .env
```
*(Catatan: Kredensial Supabase akan dihubungkan secara aktif pada Phase 1)*.

### 3. Instalasi Dependensi
```bash
npm install
```

### 4. Menjalankan Server Pengembangan (Dev Mode)
```bash
npm run dev
```
Aplikasi akan berjalan di `http://localhost:5173`.

### 5. Typecheck & Pengujian Unit
```bash
# Validasi tipe TypeScript
npm run typecheck

# Menjalankan unit tests
npm test
```

### 6. Build Produksi
```bash
npm run build
```
Hasil build produksi beserta Service Worker PWA akan dihasilkan di folder `dist/`.

---

## 📂 Struktur Folder Proyek

```text
MyFinance/
├── docs/                       # Dokumentasi teknis lengkap (Source of Truth)
├── public/                     # Aset publik, favicon, dan PWA web icons
├── src/
│   ├── app/                    # Entry point, router, layouts, dan providers
│   │   ├── layouts/            # AppLayout responsif (Desktop sidebar & Mobile bottom nav)
│   │   ├── providers/          # ThemeProvider (Light/Dark/System), QueryProvider
│   │   └── router/             # Definisi rute React Router
│   ├── components/             # Reusable UI components
│   │   ├── common/             # Common widgets
│   │   └── ui/                 # shadcn/ui primitives (Button, Card, Badge, ThemeToggle)
│   ├── features/               # Modul domain finansial terisolasi
│   │   ├── accounts/           # Akun perbankan, e-wallet, dan cash
│   │   ├── auth/               # Autentikasi dan login page
│   │   ├── bills/              # Tagihan dan pengingat
│   │   ├── budgets/            # Anggaran dan batas pengeluaran kategori
│   │   ├── dashboard/          # Ringkasan KPI dan status arsitektur
│   │   ├── debts/              # Hutang dan piutang
│   │   ├── reports/            # Laporan keuangan dan ekspor
│   │   ├── settings/           # Pengaturan, tema, dan backup/restore
│   │   └── wishlist/           # Target tabungan dan alokasi perencanaan
│   ├── lib/                    # Library pembantu & utilitas
│   │   ├── formatters/         # Format mata uang IDR & tanggal Asia/Jakarta
│   │   ├── supabase/           # Client Supabase (Phase 1 connector)
│   │   └── utils.ts            # Classnames merger (cn)
│   ├── styles/                 # Tailwind CSS & design tokens
│   ├── App.tsx
│   └── main.tsx
├── tests/                      # Unit & integration tests
│   └── unit/
├── .env.example
├── index.html
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

---

## 📖 Dokumentasi Teknis

Seluruh spesifikasi teknis dan aturan finansial mengacu pada dokumen di folder `docs/`:
- `SRS.md` — Spesifikasi kebutuhan sistem & fungsional.
- `BUSINESS_RULES.md` — Aturan baku kalkulasi finansial & perlakuan transfer/utang.
- `DATABASE_SCHEMA.md` — Skema logis database & Row Level Security.
- `ACCEPTANCE_CRITERIA.md` — Kriteria penyelesaian & pengujian pass/fail.
- `IMPLEMENTATION_ROADMAP.md` — Rencana tahapan pengerjaan proyek.
