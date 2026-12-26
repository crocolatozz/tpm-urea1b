// Pemakaian: npm run bump -- X.Y.Z
// Menyamakan nomor versi di semua file. CHANGELOG.md & "notes" version.json tetap ditulis manual.
import { readFileSync, writeFileSync } from 'node:fs';

const FILES = {
  'package.json': 1,
  'public/version.json': 1,
  'src/data/tpmData.ts': 2,
  'vite.config.js': 4,
  'src/hooks/useAppUpdater.ts': 1,
};

const next = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(next ?? '')) {
  console.error('Pemakaian: npm run bump -- X.Y.Z');
  process.exit(1);
}

const root = new URL('../', import.meta.url);
const current = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;

// Cek semua file dulu supaya tidak ada yang berubah setengah jalan
const updates = Object.entries(FILES).map(([file, expected]) => {
  const url = new URL(file, root);
  const parts = readFileSync(url, 'utf8').split(current);
  if (parts.length - 1 !== expected) {
    console.error(`${file}: ditemukan ${parts.length - 1}x "${current}", seharusnya ${expected}x. Batal.`);
    process.exit(1);
  }
  return [url, parts.join(next)];
});

updates.forEach(([url, text]) => writeFileSync(url, text));
console.log(`${current} -> ${next}. Lanjut: isi CHANGELOG.md dan "notes" di public/version.json.`);
