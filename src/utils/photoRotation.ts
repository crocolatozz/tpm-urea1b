import type { CropAreaPixels } from './imageCollage';

// Geometri editor foto untuk rotasi bebas: bingkai crop persegi harus selalu tertutup foto
// (tanpa sudut kosong) di sudut putar berapa pun.

interface Point {
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

export function normalizeRotation(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

// Sisa kemiringan terhadap kelipatan 90° terdekat (-45..45)
export function getTilt(deg: number): number {
  return deg - Math.round(deg / 90) * 90;
}

// Zoom minimum agar foto menutup bingkai: 1x di kelipatan 90°, terbesar ~1,41x di 45°
export function getFillZoom(deg: number): number {
  const rad = (Math.abs(getTilt(deg)) * Math.PI) / 180;
  return Math.cos(rad) + Math.sin(rad);
}

// Batasi geseran foto (px layar) agar bingkai bersisi min(width, height) tidak keluar dari foto
export function clampCropToPhoto(crop: Point, zoom: number, deg: number, photo: Size): Point {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const frameHalf = (Math.min(photo.width, photo.height) / 2) * getFillZoom(deg);
  const limitX = Math.max(0, (photo.width * zoom) / 2 - frameHalf);
  const limitY = Math.max(0, (photo.height * zoom) / 2 - frameHalf);

  const localX = Math.min(limitX, Math.max(-limitX, crop.x * cos + crop.y * sin));
  const localY = Math.min(limitY, Math.max(-limitY, -crop.x * sin + crop.y * cos));
  return { x: localX * cos - localY * sin, y: localX * sin + localY * cos };
}

// Area crop pada kanvas foto asli yang sudah diputar (format masukan renderEditedSlot)
export function getCropArea(
  crop: Point,
  zoom: number,
  deg: number,
  renderedSide: number,
  source: Size
): CropAreaPixels {
  const sourceSide = Math.min(source.width, source.height);
  const scale = renderedSide > 0 ? sourceSide / renderedSide : 0;
  const center = clampCropToPhoto(
    { x: crop.x * scale, y: crop.y * scale },
    zoom,
    deg,
    source
  );
  const rad = (deg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const boundsW = source.width * cos + source.height * sin;
  const boundsH = source.width * sin + source.height * cos;
  // Sisihkan tepi foto miring yang semi-transparan + selisih pembulatan piksel
  const inset = getTilt(deg) === 0 ? 0 : 3;
  const side = sourceSide / zoom;
  return {
    x: boundsW / 2 - center.x / zoom - side / 2 + inset,
    y: boundsH / 2 - center.y / zoom - side / 2 + inset,
    width: side - inset * 2,
    height: side - inset * 2,
  };
}
