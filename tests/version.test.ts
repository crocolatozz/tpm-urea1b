import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { APP_VERSION, STORAGE_VERSION } from '../src/data/tpmData';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('nomor versi sama di semua sumber', () => {
  expect(STORAGE_VERSION).toBe(APP_VERSION);
  expect(JSON.parse(read('package.json')).version).toBe(APP_VERSION);
  expect(JSON.parse(read('public/version.json')).version).toBe(APP_VERSION);
  expect(read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)?.[1]).toBe(APP_VERSION);
  expect(read('vite.config.js')).toContain(`cacheId: 'tpm-urea1b-v${APP_VERSION}'`);
});
