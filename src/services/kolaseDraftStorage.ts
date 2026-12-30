import type { ShiftName } from '../data/tpmData';
import {
  canvasToJpegBlob,
  restorePhotoSlot,
  type LoadedPhotoSlot,
  type PhotoEditParams,
} from '../utils/imageCollage';

// Draft kolase (foto + keterangan) disimpan di IndexedDB HP ini saja agar selamat dari cold start.
// Foto disimpan sebagai ArrayBuffer karena penyimpanan Blob di IndexedDB Safari iOS tidak konsisten.

const DB_NAME = 'tpm_kolase_draft';
const DB_VERSION = 1;
const META_STORE = 'meta';
const PHOTO_STORE = 'photos';
const META_KEY = 'current';
const DRAFT_JPEG_QUALITY = 0.92;
const MAX_ROWS = 3;
const MAX_CAPTION_LEN = 30;

export interface KolaseDraft {
  date: string;
  shift: ShiftName;
  area: string;
  captions: [string, string, string];
  submitted: boolean;
  before: Array<LoadedPhotoSlot | null>;
  after: Array<LoadedPhotoSlot | null>;
}

interface StoredSlot {
  sourceId: string;
  canvasId: string;
  fileSize?: number;
  lastModified?: number;
  editParams?: PhotoEditParams;
}

export interface StoredDraftMeta extends Omit<KolaseDraft, 'before' | 'after'> {
  before: Array<StoredSlot | null>;
  after: Array<StoredSlot | null>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function parseEditParams(value: unknown): PhotoEditParams | undefined {
  if (!isRecord(value) || !isRecord(value.crop)) return undefined;
  const x = toFiniteNumber(value.crop.x);
  const y = toFiniteNumber(value.crop.y);
  const zoom = toFiniteNumber(value.zoom);
  const rotation = toFiniteNumber(value.rotation);
  if (x === undefined || y === undefined || zoom === undefined || rotation === undefined) {
    return undefined;
  }
  return { crop: { x, y }, zoom, rotation };
}

function parseStoredSlots(value: unknown): Array<StoredSlot | null> {
  const list: unknown[] = Array.isArray(value) ? value : [];
  return Array.from({ length: MAX_ROWS }, (_, idx) => {
    const item = list[idx];
    if (
      !isRecord(item) ||
      typeof item.sourceId !== 'string' ||
      typeof item.canvasId !== 'string'
    ) {
      return null;
    }
    return {
      sourceId: item.sourceId,
      canvasId: item.canvasId,
      fileSize: toFiniteNumber(item.fileSize),
      lastModified: toFiniteNumber(item.lastModified),
      editParams: parseEditParams(item.editParams),
    };
  });
}

// Data rusak tidak boleh membuat aplikasi crash berulang di setiap cold start
export function parseDraftMeta(raw: unknown): StoredDraftMeta | null {
  if (!isRecord(raw)) return null;
  const { date, shift, area } = raw;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (shift !== 'PAGI' && shift !== 'SORE' && shift !== 'MALAM') return null;

  const rawCaptions: unknown[] = Array.isArray(raw.captions) ? raw.captions : [];
  const caption = (idx: number): string => {
    const text = rawCaptions[idx];
    return typeof text === 'string' ? text.slice(0, MAX_CAPTION_LEN) : '';
  };
  const meta: StoredDraftMeta = {
    date,
    shift,
    area: typeof area === 'string' ? area : '',
    captions: [caption(0), caption(1), caption(2)],
    submitted: raw.submitted === true,
    before: parseStoredSlots(raw.before),
    after: parseStoredSlots(raw.after),
  };
  return hasDraftContent(meta) ? meta : null;
}

function hasDraftContent(draft: {
  captions: string[];
  before: unknown[];
  after: unknown[];
}): boolean {
  return (
    draft.before.some(Boolean) || draft.after.some(Boolean) || draft.captions.some((c) => c !== '')
  );
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Koneksi dibuka per operasi: Safari iOS memutus koneksi lama saat aplikasi lama di background
async function withDb<T>(run: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const request = indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    request.result.createObjectStore(META_STORE);
    request.result.createObjectStore(PHOTO_STORE);
  };
  const db = await requestToPromise(request);
  try {
    return await run(db);
  } finally {
    db.close();
  }
}

// Satu canvas = satu foto tersimpan, jadi tukar slot/ubah teks tidak meng-encode ulang foto
const canvasIds = new WeakMap<HTMLCanvasElement, string>();

function getCanvasId(canvas: HTMLCanvasElement): string {
  let id = canvasIds.get(canvas);
  if (!id) {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    canvasIds.set(canvas, id);
  }
  return id;
}

// Mencegah state kosong menghapus draft yang gagal dibaca (bukan benar-benar tidak ada)
let draftKnown = false;
let persistRequested = false;

async function writeDraft(draft: KolaseDraft): Promise<void> {
  if (!hasDraftContent(draft)) {
    if (!draftKnown) return;
    await withDb(async (db) => {
      const tx = db.transaction([META_STORE, PHOTO_STORE], 'readwrite');
      tx.objectStore(META_STORE).clear();
      tx.objectStore(PHOTO_STORE).clear();
      await transactionDone(tx);
    });
    return;
  }

  if (!persistRequested) {
    persistRequested = true;
    void navigator.storage?.persist?.().catch(() => false);
  }

  await withDb(async (db) => {
    const storedIds = new Set(
      (
        await requestToPromise(
          db.transaction(PHOTO_STORE, 'readonly').objectStore(PHOTO_STORE).getAllKeys()
        )
      ).map(String)
    );
    const usedIds = new Set<string>();

    const storeCanvas = async (canvas: HTMLCanvasElement): Promise<string | null> => {
      const id = getCanvasId(canvas);
      if (!storedIds.has(id)) {
        // Canvas 0x0 = foto sudah diganti/dihapus; snapshot terbaru menyusul di antrean
        if (!canvas.width || !canvas.height) return null;
        const blob = await canvasToJpegBlob(canvas, DRAFT_JPEG_QUALITY);
        if (!blob) throw new Error('Gagal meng-encode foto draft');
        const buffer = await blob.arrayBuffer();
        const tx = db.transaction(PHOTO_STORE, 'readwrite');
        tx.objectStore(PHOTO_STORE).put(buffer, id);
        await transactionDone(tx);
        storedIds.add(id);
      }
      usedIds.add(id);
      return id;
    };

    const storeSlots = async (
      slots: Array<LoadedPhotoSlot | null>
    ): Promise<Array<StoredSlot | null>> => {
      const result: Array<StoredSlot | null> = [];
      for (const slot of slots) {
        const sourceId = slot ? await storeCanvas(slot.sourceCanvas) : null;
        const canvasId = slot && sourceId ? await storeCanvas(slot.canvas) : null;
        result.push(
          slot && sourceId && canvasId
            ? {
                sourceId,
                canvasId,
                fileSize: slot.fileSize,
                lastModified: slot.lastModified,
                editParams: slot.editParams,
              }
            : null
        );
      }
      return result;
    };

    const meta: StoredDraftMeta = {
      date: draft.date,
      shift: draft.shift,
      area: draft.area,
      captions: draft.captions,
      submitted: draft.submitted,
      before: await storeSlots(draft.before),
      after: await storeSlots(draft.after),
    };

    const tx = db.transaction([META_STORE, PHOTO_STORE], 'readwrite');
    tx.objectStore(META_STORE).put(meta, META_KEY);
    storedIds.forEach((id) => {
      if (!usedIds.has(id)) tx.objectStore(PHOTO_STORE).delete(id);
    });
    await transactionDone(tx);
  });
  draftKnown = true;
}

let pendingDraft: KolaseDraft | null = null;
let activeSave: Promise<void> | null = null;

// Hanya satu penyimpanan berjalan; perubahan selama itu digabung ke snapshot terbaru
export function saveKolaseDraft(draft: KolaseDraft, onError: () => void): void {
  pendingDraft = draft;
  if (activeSave) return;
  activeSave = (async () => {
    while (pendingDraft) {
      const next = pendingDraft;
      pendingDraft = null;
      try {
        await writeDraft(next);
      } catch (error) {
        console.warn('Gagal menyimpan draft kolase:', error);
        onError();
      }
    }
    activeSave = null;
  })();
}

export interface LoadedKolaseDraft extends KolaseDraft {
  failedPhotos: number;
}

export async function loadKolaseDraft(): Promise<LoadedKolaseDraft | null> {
  await activeSave;
  const stored = await withDb(async (db) => {
    const tx = db.transaction([META_STORE, PHOTO_STORE], 'readonly');
    const photoStore = tx.objectStore(PHOTO_STORE);
    const [rawMeta, keys, buffers] = await Promise.all([
      requestToPromise<unknown>(tx.objectStore(META_STORE).get(META_KEY)),
      requestToPromise(photoStore.getAllKeys()),
      requestToPromise<unknown[]>(photoStore.getAll()),
    ]);
    return { rawMeta, photos: new Map(keys.map((key, idx) => [String(key), buffers[idx]])) };
  });
  draftKnown = true;

  const meta = parseDraftMeta(stored.rawMeta);
  if (!meta) return null;

  const toBlob = (id: string): Blob | null => {
    const buffer = stored.photos.get(id);
    return buffer instanceof ArrayBuffer ? new Blob([buffer], { type: 'image/jpeg' }) : null;
  };

  let failedPhotos = 0;
  const restoreSlots = async (
    slots: Array<StoredSlot | null>
  ): Promise<Array<LoadedPhotoSlot | null>> => {
    const result: Array<LoadedPhotoSlot | null> = [];
    // Berurutan agar RAM HP tidak melonjak
    for (const item of slots) {
      if (!item) {
        result.push(null);
        continue;
      }
      const sourceBlob = toBlob(item.sourceId);
      const editedBlob = item.canvasId !== item.sourceId ? toBlob(item.canvasId) : null;
      const slot = sourceBlob ? await restorePhotoSlot(sourceBlob, editedBlob) : null;
      if (!slot) {
        failedPhotos += 1;
        result.push(null);
        continue;
      }
      canvasIds.set(slot.sourceCanvas, item.sourceId);
      if (slot.canvas !== slot.sourceCanvas) canvasIds.set(slot.canvas, item.canvasId);
      result.push({
        ...slot,
        fileSize: item.fileSize,
        lastModified: item.lastModified,
        editParams: slot.canvas !== slot.sourceCanvas ? item.editParams : undefined,
      });
    }
    return result;
  };

  return {
    ...meta,
    before: await restoreSlots(meta.before),
    after: await restoreSlots(meta.after),
    failedPhotos,
  };
}
