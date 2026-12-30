import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Cropper, { type MediaSize, type Point } from 'react-easy-crop';
import 'react-easy-crop/react-easy-crop.css';
import {
  COLLAGE_CELL_ASPECT,
  renderEditedSlot,
  type LoadedPhotoSlot,
} from '../utils/imageCollage';
import {
  clampCropToPhoto,
  getCropArea,
  getFillZoom,
  getTilt,
  normalizeRotation,
} from '../utils/photoRotation';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { IconImageSwap, IconRotateCw } from './Icons';

const MAX_ZOOM = 3;
// Putaran dua jari baru aktif setelah lewat ambang ini, agar cubit-zoom tidak ikut memiringkan foto
const TWIST_START_DEG = 8;
// Menempel ke posisi lurus (kelipatan 90°) bila sudah sangat dekat
const SNAP_DEG = 1.5;
// Di bawah 45 agar slider tidak melompat ke kelipatan 90° berikutnya
const MAX_TILT_DEG = 44;

interface PhotoEditorModalProps {
  isOpen: boolean;
  slotLabel: string;
  slot: LoadedPhotoSlot | null;
  isReplacing?: boolean;
  onSave: (updatedSlot: LoadedPhotoSlot) => void;
  onReplacePhoto: () => void;
  onCancel: () => void;
  onError?: (message: string) => void;
}

export const PhotoEditorModal: React.FC<PhotoEditorModalProps> = ({
  isOpen,
  slotLabel,
  slot,
  isReplacing = false,
  onSave,
  onReplacePhoto,
  onCancel,
  onError,
}) => {
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  // Zoom relatif terhadap zoom minimum yang menutup bingkai, jadi 1x selalu pas di sudut berapa pun
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [mediaSize, setMediaSize] = useState<{ width: number; height: number } | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const hasInteractedRef = useRef(false);
  const twistRef = useRef({ total: 0, active: false, angle: 0 });

  useEffect(() => {
    if (!isOpen || !slot) return;
    setCrop(slot.editParams?.crop ?? { x: 0, y: 0 });
    setZoom(slot.editParams?.zoom ?? 1);
    setRotation(slot.editParams?.rotation ?? 0);
    hasInteractedRef.current = false;
    setIsSaving(false);
  }, [isOpen, slot]);

  const handleMediaSize = useCallback(({ width, height }: MediaSize) => {
    setMediaSize((prev) =>
      prev && prev.width === width && prev.height === height ? prev : { width, height }
    );
  }, []);

  useModalScrollLock(isOpen && slot !== null);

  if (!isOpen || !slot || typeof document === 'undefined') return null;

  const isBusy = isSaving || isReplacing;
  const cropImageUrl = slot.sourceUrl || slot.previewUrl;
  const fillZoom = getFillZoom(rotation);
  const actualZoom = zoom * fillZoom;
  const frameSide = mediaSize ? Math.min(mediaSize.width, mediaSize.height) : 0;
  const visibleCrop = mediaSize ? clampCropToPhoto(crop, actualZoom, rotation, mediaSize) : crop;
  const tilt = getTilt(rotation);

  // Cropper mengirim ulang posisi saat memuat foto; abaikan agar crop tersimpan tidak bergeser
  const handleCropChange = (next: Point) => {
    if (hasInteractedRef.current) setCrop(next);
  };

  const handleInteractionStart = () => {
    hasInteractedRef.current = true;
    twistRef.current = { total: 0, active: false, angle: rotation };
  };

  const handleTwist = (nextRotation: number) => {
    if (isBusy) return;
    const twist = twistRef.current;
    let delta = normalizeRotation(nextRotation - rotation + 180) - 180;
    if (!twist.active) {
      twist.total += delta;
      if (Math.abs(twist.total) < TWIST_START_DEG) return;
      twist.active = true;
      delta = twist.total - Math.sign(twist.total) * TWIST_START_DEG;
    }
    twist.angle += delta;
    const angleTilt = getTilt(twist.angle);
    setRotation(
      normalizeRotation(Math.abs(angleTilt) <= SNAP_DEG ? twist.angle - angleTilt : twist.angle)
    );
  };

  const handleTiltChange = (nextTilt: number) => {
    setRotation((prev) => normalizeRotation(prev - getTilt(prev) + nextTilt));
  };

  const handleRotate90 = () => {
    if (isBusy) return;
    setRotation((prev) => (prev + 90) % 360);
  };

  const handleReset = () => {
    if (isBusy) return;
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
  };

  const handleSave = async () => {
    if (isBusy) return;
    setIsSaving(true);
    try {
      const area = getCropArea(visibleCrop, actualZoom, rotation, frameSide, slot.sourceCanvas);
      const edited = await renderEditedSlot(slot, area, rotation, {
        crop: visibleCrop,
        zoom,
        rotation,
      });
      if (edited) {
        onSave(edited);
      } else {
        onError?.('Gagal menyimpan hasil edit foto.');
        onCancel();
      }
    } catch {
      onError?.('Terjadi kesalahan saat memproses edit foto.');
      onCancel();
    } finally {
      setIsSaving(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="photo-editor-title"
      onTouchStart={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[9999] flex touch-none items-center justify-center overscroll-contain bg-slate-950/88 pt-[calc(14px+env(safe-area-inset-top))] pr-[calc(14px+env(safe-area-inset-right))] pb-[calc(14px+env(safe-area-inset-bottom))] pl-[calc(14px+env(safe-area-inset-left))] backdrop-blur-[4px]"
    >
      {/* Fade tanpa scale: Cropper mengukur bingkai saat modal muncul, animasi scale membuatnya salah ukur */}
      <div className="app-fade-in flex max-h-full w-full max-w-[440px] touch-pan-y flex-col gap-3.5 overflow-y-auto overscroll-contain rounded-2xl border border-slate-700/80 bg-slate-900 p-4 text-white shadow-[0_12px_36px_rgba(2,6,23,0.85)]">
        {/* Header Atas */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <h3 id="photo-editor-title" className="truncate text-[15px] font-bold text-white sm:text-base">
            Atur Foto ({slotLabel})
          </h3>
          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => {
              e.stopPropagation();
              onReplacePhoto();
            }}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-300 transition hover:bg-sky-500/25 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <IconImageSwap className="h-4 w-4" /> Ganti Foto
          </button>
        </div>

        {/* Kanvas Tengah react-easy-crop */}
        <div className="relative h-[min(290px,42dvh)] w-full shrink-0 touch-none overflow-hidden rounded-xl border border-slate-800 bg-slate-950 sm:h-[min(330px,48dvh)]">
          <Cropper
            key={cropImageUrl}
            image={cropImageUrl}
            crop={visibleCrop}
            zoom={actualZoom}
            rotation={rotation}
            aspect={COLLAGE_CELL_ASPECT}
            cropSize={frameSide > 0 ? { width: frameSide, height: frameSide } : undefined}
            minZoom={fillZoom}
            maxZoom={MAX_ZOOM * fillZoom}
            showGrid={true}
            onCropChange={handleCropChange}
            onZoomChange={(next) => setZoom(Math.min(MAX_ZOOM, Math.max(1, next / fillZoom)))}
            onRotationChange={handleTwist}
            onInteractionStart={handleInteractionStart}
            setMediaSize={handleMediaSize}
          />
          {isReplacing && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-slate-950/75 backdrop-blur-[2px]">
              <span className="spinner h-6 w-6 border-sky-400/30! border-t-sky-400!" />
              <span className="text-xs font-semibold text-sky-200">Memuat foto baru...</span>
            </div>
          )}
        </div>

        {/* Kontrol Bawah */}
        <div className="flex shrink-0 flex-col gap-3">
          <p className="-mt-1 text-center text-xs text-slate-400">
            Cubit untuk zoom • Putar 2 jari untuk memiringkan
          </p>
          <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2">
            <span className="w-10 shrink-0 text-xs font-semibold text-slate-300">Miring</span>
            <input
              type="range"
              aria-label="Kemiringan foto"
              disabled={isBusy}
              min={-MAX_TILT_DEG}
              max={MAX_TILT_DEG}
              step={1}
              value={Math.round(tilt)}
              onChange={(e) => handleTiltChange(parseInt(e.target.value, 10))}
              className="h-1.5 w-full min-w-0 touch-pan-x cursor-pointer accent-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
            />
            <span className="w-8 shrink-0 text-right font-mono text-xs font-semibold tabular-nums text-sky-300">
              {Math.round(tilt)}°
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2">
              <span className="shrink-0 text-xs font-semibold text-slate-300">Zoom</span>
              <input
                type="range"
                aria-label="Zoom foto"
                disabled={isBusy}
                min={1}
                max={MAX_ZOOM}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(parseFloat(e.target.value))}
                className="h-1.5 w-full min-w-0 touch-pan-x cursor-pointer accent-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              />
              <span className="w-8 shrink-0 text-right font-mono text-xs font-semibold tabular-nums text-sky-300">
                {zoom.toFixed(1)}x
              </span>
            </div>

            <button
              type="button"
              disabled={isBusy}
              onClick={handleRotate90}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-2 text-[13px] font-bold text-white transition hover:bg-slate-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <IconRotateCw className="h-4 w-4 text-sky-400" /> 90°
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={handleReset}
              className="shrink-0 cursor-pointer rounded-lg border border-rose-500/35 bg-rose-500/15 px-2.5 py-2 text-[13px] font-semibold text-rose-300 transition hover:bg-rose-500/25 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Reset
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={isSaving}
              onClick={(e) => {
                e.stopPropagation();
                onCancel();
              }}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-lg border border-slate-600 bg-slate-800 px-4 py-2.5 text-[14px] font-semibold text-slate-200 transition hover:bg-slate-700 active:scale-[0.98] disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={(e) => {
                e.stopPropagation();
                void handleSave();
              }}
              className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center gap-2 rounded-lg border-0 bg-sky-600 px-4 py-2.5 text-[14px] font-bold text-white transition hover:bg-sky-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? (
                <>
                  <span className="spinner" /> Menyimpan...
                </>
              ) : (
                'Simpan'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
