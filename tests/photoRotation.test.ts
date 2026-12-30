import { expect, test } from 'bun:test';
import {
  clampCropToPhoto,
  getCropArea,
  getFillZoom,
  getTilt,
  normalizeRotation,
} from '../src/utils/photoRotation';

test('kelipatan 90° berperilaku seperti sebelumnya', () => {
  for (const deg of [0, 90, 180, 270]) expect(getFillZoom(deg)).toBe(1);
  expect(getFillZoom(45)).toBeCloseTo(Math.SQRT2);
  expect(getCropArea({ x: 0, y: 0 }, 1, 0, 300, { width: 1200, height: 1600 })).toEqual({
    x: 0, y: 200, width: 1200, height: 1200,
  });
  const rotated = getCropArea({ x: 0, y: 0 }, 1, 90, 300, { width: 1200, height: 1600 });
  expect(rotated.x).toBeCloseTo(200);
  expect(rotated.y).toBeCloseTo(0);
  // Geser foto ke bawah = ambil bagian atas foto
  expect(getCropArea({ x: 0, y: 999 }, 1, 0, 300, { width: 1200, height: 1600 }).y).toBe(0);
});

test('normalisasi sudut', () => {
  expect(normalizeRotation(-30)).toBe(330);
  expect(normalizeRotation(725)).toBe(5);
  expect(getTilt(330)).toBe(-30);
  expect(getTilt(100)).toBe(10);
});

test('bingkai selalu tertutup foto di semua sudut, zoom, dan geseran', () => {
  for (const photo of [{ width: 300, height: 400 }, { width: 640, height: 360 }]) {
    const half = Math.min(photo.width, photo.height) / 2;
    for (let deg = 0; deg < 360; deg += 7) {
      for (const factor of [1, 1.7, 3]) {
        for (const raw of [{ x: 0, y: 0 }, { x: 900, y: -900 }, { x: -50, y: 700 }]) {
          const zoom = factor * getFillZoom(deg);
          const crop = clampCropToPhoto(raw, zoom, deg, photo);
          const rad = (deg * Math.PI) / 180;
          for (const [cx, cy] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
            const dx = cx - crop.x;
            const dy = cy - crop.y;
            const localX = dx * Math.cos(rad) + dy * Math.sin(rad);
            const localY = -dx * Math.sin(rad) + dy * Math.cos(rad);
            expect(Math.abs(localX)).toBeLessThanOrEqual((photo.width * zoom) / 2 + 1e-6);
            expect(Math.abs(localY)).toBeLessThanOrEqual((photo.height * zoom) / 2 + 1e-6);
          }
        }
      }
    }
  }
});
