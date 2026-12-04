<p align="center">
  <img src="public/icons/myfinance_logo%20-%20Copy.jpg" alt="MyFinance Logo" width="120" style="border-radius: 16px;" />
</p>

<h1 align="center">MyFinance — Personal & Family Finance Management (PWA)</h1>

<p align="center">
  Aplikasi <em>Personal & Family Finance Management</em> berbasis Progressive Web App (PWA) dengan pencatatan keuangan akurat, transfer atomik antar akun, anggaran, tagihan, hutang/piutang, analitik arus kas, dan cadangan/pemulihan data atomik.
</p>

<p align="center">
  <a href="https://rikiteguhmaulana.github.io/MyFinance/"><strong>🌐 Buka Aplikasi Live (GitHub Pages)</strong></a>
</p>

## 🚀 Fitur Utama & Arsitektur (v1.0 Complete)

- **Frontend Core:** React 19, TypeScript (Strict Mode), Vite 6, Recharts.
- **Styling & UI:** Tailwind CSS, shadcn/ui design tokens, Lucide Icons, Modal Mengambang.
- **Theme:** Dukungan tema Terang (*Light*), Gelap (*Dark*), dan Sinkronisasi Sistem (*System*).
- **Format Regional:** Mata uang Rupiah penuh (`IDR` / `BIGINT` + `decimal.js-light`) dan Zona Waktu `Asia/Jakarta`.
- **Mode Pribadi & Ruang Keluarga (3-Tier RBAC):** User baru mulai di Mode Pribadi dan dapat mengaktifkan Ruang Keluarga dengan hierarki akses **Owner**, **Admin**, dan **Member** (terisolasi ketat lewat PostgreSQL RLS).
- **Modul Lengkap:** Akun & Dompet, Transaksi & Transfer Atomik, Anggaran, Tagihan & Pengingat, Hutang & Piutang (+ Net Worth), Wishlist & Goals, Laporan & Analitik (Export CSV/PDF), serta Backup & Restore JSON ber-checksum SHA-256.
- **PWA & Offline Safety:** Service Worker via Workbox dengan isolasi ketat (Network-Only untuk API Supabase untuk mematuhi integritas data finansial).
- **Database & Auth:** Supabase PostgreSQL dengan Row Level Security (RLS), `SECURITY DEFINER` RPCs, dan Supabase Auth (Email + Google OAuth PKCE).

---

## 🛠️ Prasyarat

- **Node.js:** Versi `>= 20.x` (Direkomendasikan Node.js LTS).
- **npm:** Versi `>= 10.x`.

---

## 📦 Instalasi & Menjalankan Proyek

### 1. Kloning & Masuk ke Direktori Proyek
```bash
git clone https://github.com/rikiteguhmaulana/MyFinance.git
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
