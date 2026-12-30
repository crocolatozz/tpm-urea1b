# Dashboard & Kolase Foto TPM Urea 1B

PWA mobile-first untuk operator pabrik: jadwal TPM + pembuat kolase foto Before/After yang dikirim ke WhatsApp.
Stack: React 19, TypeScript, Vite, Tailwind 4, Firestore. UI, changelog, dan komentar kode berbahasa Indonesia.

## Perintah
- `bun install` (lockfile: `bun.lock`), `npm run dev` (port 3000)
- Wajib lolos sebelum commit: `npm run lint` (type-check), `npm test`, dan `npm run build`. Workflow deploy menjalankan ketiganya dan batal deploy jika ada yang gagal.
- Tes ada di `tests/` (Bun): logika shift/tanggal/rotasi dan kesamaan nomor versi. Jangan ubah ekspektasi tes hanya supaya lolos.
- Tambah library dengan `bun add` dan commit `bun.lock`; CI menolak lockfile yang tidak sinkron
- `npm run bump -- X.Y.Z`: samakan versi di semua file

## Bahaya
- **Push ke `main` = langsung deploy ke GitHub Pages** yang dipakai operator. Kerja di branch; merge hanya jika diminta.
- **Firestore yang dipakai selalu produksi.** Di `npm run dev` tulis/hapus dimatikan otomatis (`FIRESTORE_WRITE_DISABLED` di `shiftReportSync.ts`), tetapi `npm run preview` dan hasil build tetap menulis data asli: blokir jaringan Firestore saat menguji kirim/reset laporan di sana.
- `firestore.rules` tidak ikut ter-deploy oleh workflow; perubahannya harus dipasang manual di Firebase.
- Repo ini publik: jangan commit secret atau data internal pabrik.

## Peta kode
- `src/App.tsx`: shell, tab, footer, sinkron laporan
- `src/components/DashboardView.tsx`: jadwal; `KolaseView.tsx`: kolase, picker, kirim WhatsApp
- `src/data/tpmData.ts`: rotasi 15 hari, logika shift/tanggal, localStorage, `APP_VERSION`
- `src/utils/imageCollage.ts`: resize foto, HEIC, render canvas. Preview di `KolaseView` harus tetap identik dengan hasil export canvas
- `src/utils/photoRotation.ts`: geometri rotasi bebas editor; `editParams.zoom` relatif terhadap zoom minimum yang menutup bingkai
- `src/services/kolaseDraftStorage.ts`: draft kolase (foto + keterangan) di IndexedDB, dipulihkan saat cold start
- `src/services/shiftReportSync.ts`: baca/tulis Firestore; `src/hooks/useAppUpdater.ts`: update PWA

## Versi & changelog
- Setiap perubahan aplikasi: bump versi (PATCH = bug/polesan, MINOR = fitur/logika bisnis, MAJOR = rombak arsitektur), lalu tambah entri teratas di `CHANGELOG.md` (`## [X.Y.Z] - YYYY-MM-DD`; `### Ditambahkan` / `### Diperbaiki` / `### Diubah`) dan perbarui `notes` di `public/version.json`. Perubahan tooling/dokumentasi saja tidak perlu bump.
- `CHANGELOG.md` diimpor lewat `?raw` saat build. Jangan diganti `fetch` (404 di subpath, gagal offline).
- Jangan ubah nama aplikasi atau footer: `Dibuat untuk mempermudah laporan TPM Urea 1B`, `© 2026 — Developed by FIKRI`, dan badge versi yang membuka changelog.

## Shift & tanggal
- PAGI 07:00–14:59, SORE 15:00–22:59, MALAM 23:00–06:59.
- Pukul 00:00–06:59, tanggal operasional = kemarin (H-1), shift MALAM. Berlaku di jadwal, badge shift aktif, dan default kolase.
- Jangan pakai `toISOString()` atau `new Date("YYYY-MM-DD")` untuk tanggal operasional (bug UTC). Pakai komponen tanggal lokal dan helper di `tpmData.ts`.
- Format: jadwal `15 November 2026`, kolase `15/11/2026`.

## UI & foto
- Tema gelap slate (`#020617` latar). Input header kolase rata tengah di iOS dan Android.
- Header/tab dirender 3x (`AppHeaderNav`): di dalam tiap panel agar scroll native, plus satu header melayang yang hanya tampil saat geser antar-tab. Jangan menggerakkan header lewat JavaScript saat scroll vertikal (bergetar).
- Modal/toast dirender lewat `createPortal` ke `document.body`, dengan safe-area dan `useModalScrollLock`.
- Input foto tetap `accept="image/*"` (selain itu Samsung Browser membuka File Manager). Jangan pakai `window.alert()`; pakai toast.
- Pertahankan resize via `createImageBitmap` beserta fallback-nya, dan bersihkan canvas/object URL: 6 foto besar bisa menghabiskan RAM HP.
- Kirim WhatsApp butuh minimal 1 keterangan kegiatan terisi.

## PWA
- Harus berfungsi penuh saat offline.
- Jangan auto-reload atau memunculkan prompt update selama ada foto yang belum dikirim (`effectiveHasFilledPhotos` di `App.tsx`).
- Jangan menghapus fitur yang berjalan tanpa diminta.
