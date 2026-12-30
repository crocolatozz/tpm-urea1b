import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  APP_VERSION,
  ensureStorageVersionGuard,
  formatDateIndo,
  getAreaForDateAndShift,
  getOperationalShiftInfo,
  loadSavedPreferences,
  savePreferences,
  type GridType,
  type ReportedLogEntry,
  type ShiftName,
} from './data/tpmData';
import {
  collectSlotBlobUrls,
  disposeSlotCanvases,
  freeSlotArray,
  type LoadedPhotoSlot,
} from './utils/imageCollage';
import { useNativeTouchGuard } from './hooks/useNativeTouchGuard';
import { useIsAnyModalOpen } from './hooks/useModalScrollLock';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  UPDATE_VALIDATION_TTL_MS,
  UPDATING_FROM_STORAGE_KEY,
  useAppUpdater,
} from './hooks/useAppUpdater';
import {
  publishShiftReport,
  subscribeToShiftReports,
  unpublishShiftReport,
} from './services/shiftReportSync';
import { loadKolaseDraft, saveKolaseDraft } from './services/kolaseDraftStorage';
import { DashboardView } from './components/DashboardView';
import { KolaseView, type KolaseToastKind } from './components/KolaseView';
import { GuideModal } from './components/GuideModal';
import { ChangelogModal } from './components/ChangelogModal';
import { IosInstallModal } from './components/IosInstallModal';
import { ForceUpdateModal } from './components/ForceUpdateModal';
import { OfflineBanner } from './components/OfflineBanner';
import {
  IconAlertTriangle,
  IconCalendar,
  IconCamera,
  IconCheck,
  IconDownload,
  IconHelpCircle,
  IconLoader,
  IconSettings,
  IconXCircle,
} from './components/Icons';

type AppRoute = 'jadwal' | 'kolase';

interface KolaseContextState {
  date: string;
  shift: ShiftName;
  area: string;
}

interface ParsedHashRoute {
  route: AppRoute;
  date?: string;
  shift?: ShiftName;
  area?: string;
}

interface UnifiedToastState {
  message: string;
  kind: KolaseToastKind;
}

function parseLocationToRouteState(): ParsedHashRoute {
  const hash = window.location.hash || '';
  if (hash.startsWith('#kolase')) {
    const queryIdx = hash.indexOf('?');
    const searchStr = queryIdx !== -1 ? hash.slice(queryIdx + 1) : '';
    const params = new URLSearchParams(searchStr);
    const rawDate = params.get('date') || undefined;
    const rawShift = params.get('shift') || undefined;
    const rawArea = params.get('area');
    return {
      route: 'kolase',
      date: rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined,
      shift:
        rawShift && (['PAGI', 'SORE', 'MALAM'] as const).includes(rawShift as ShiftName)
          ? (rawShift as ShiftName)
          : undefined,
      area: rawArea !== null ? rawArea : undefined,
    };
  }

  const legacyParams = new URLSearchParams(window.location.search);
  if (legacyParams.has('date') || legacyParams.has('shift') || legacyParams.has('area')) {
    const rawDate = legacyParams.get('date') || undefined;
    const rawShift = legacyParams.get('shift') || undefined;
    const rawArea = legacyParams.get('area');
    return {
      route: 'kolase',
      date: rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined,
      shift:
        rawShift && (['PAGI', 'SORE', 'MALAM'] as const).includes(rawShift as ShiftName)
          ? (rawShift as ShiftName)
          : undefined,
      area: rawArea !== null ? rawArea : undefined,
    };
  }

  return {
    route: 'jadwal',
  };
}

function buildInitialKolaseContext(parsed: ParsedHashRoute): KolaseContextState {
  const op = getOperationalShiftInfo();
  const date = parsed.date || op.dateStr;
  const shift = parsed.shift || op.shift;
  const area = parsed.area !== undefined ? parsed.area : getAreaForDateAndShift(date, shift);
  return { date, shift, area };
}

interface AppHeaderNavProps {
  wrapperRef: React.RefObject<HTMLDivElement | null>;
  // Hanya untuk header melayang; header di dalam panel memakai indikator statis sesuai route
  indicatorTrackRef?: React.RefObject<HTMLDivElement | null>;
  indicatorBarRef?: React.RefObject<HTMLDivElement | null>;
  route: AppRoute;
  onOpenGuide: () => void;
  onNavigateJadwal: () => void;
  onNavigateKolase: () => void;
}

const AppHeaderNav: React.FC<AppHeaderNavProps> = React.memo(({
  wrapperRef,
  indicatorTrackRef,
  indicatorBarRef,
  route,
  onOpenGuide,
  onNavigateJadwal,
  onNavigateKolase,
}) => (
  <div
    ref={wrapperRef}
    aria-hidden={indicatorBarRef ? true : undefined}
    className={`flex flex-col gap-3.5 pt-5 pb-3.5 ${
      indicatorBarRef
        ? 'pointer-events-none invisible absolute top-0 right-0 left-0 z-20 will-change-transform'
        : ''
    }`}
  >
    <header className="flex flex-col items-center text-center">
      <h1 className="mb-1 flex items-center justify-center gap-2 text-[21px] font-bold tracking-tight text-white sm:text-[22px]">
        <IconSettings className="h-5 w-5 text-sky-400" />
        <span>Dashboard TPM Urea 1B</span>
      </h1>
      <p className="text-sm text-slate-300">Monitoring Jadwal &amp; Pembuatan Kolase Foto</p>
      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={onOpenGuide}
          className="pointer-events-auto inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-[18px] py-[7px] text-[13px] font-semibold text-sky-300 transition hover:bg-sky-500/25 active:scale-[0.96]"
        >
          <IconHelpCircle className="h-4 w-4" /> Panduan
        </button>
      </div>
    </header>

    <nav className="flex flex-col gap-1.5" aria-label="Navigasi utama">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <a
          href="#jadwal"
          aria-current={route === 'jadwal' ? 'page' : undefined}
          onClick={(e) => {
            e.preventDefault();
            onNavigateJadwal();
          }}
          className={`pointer-events-auto flex min-w-0 items-center justify-center gap-2.5 rounded-xl border p-3 text-white no-underline transition sm:gap-3 sm:p-3.5 ${
            route === 'jadwal'
              ? 'border-sky-500/70 bg-sky-950/60 shadow-[0_0_0_1px_rgba(56,189,248,0.2)]'
              : 'border-slate-800 bg-slate-900 hover:border-slate-700'
          }`}
        >
          <IconCalendar className="h-5 w-5 shrink-0 text-sky-400" />
          <div className="min-w-0 text-left">
            <h3 className="truncate text-[16px] font-bold text-white">Jadwal TPM</h3>
            <p className="truncate text-xs text-slate-300">Monitoring Rutin</p>
          </div>
        </a>

        <a
          href="#kolase"
          aria-current={route === 'kolase' ? 'page' : undefined}
          onClick={(e) => {
            e.preventDefault();
            onNavigateKolase();
          }}
          className={`pointer-events-auto flex min-w-0 items-center justify-center gap-2.5 rounded-xl border p-3 text-white no-underline transition sm:gap-3 sm:p-3.5 ${
            route === 'kolase'
              ? 'border-sky-500/70 bg-sky-950/60 shadow-[0_0_0_1px_rgba(56,189,248,0.2)]'
              : 'border-slate-800 bg-slate-900 hover:border-slate-700'
          }`}
        >
          <IconCamera className="h-5 w-5 shrink-0 text-sky-400" />
          <div className="min-w-0 text-left">
            <h3 className="truncate text-[16px] font-bold text-white">Kolase Foto</h3>
            <p className="truncate text-xs text-slate-300">Before &amp; After</p>
          </div>
        </a>
      </div>

      <div
        ref={indicatorTrackRef}
        aria-hidden="true"
        className="relative h-[3px] w-full overflow-hidden rounded-full bg-slate-800/85"
      >
        <div
          ref={indicatorBarRef}
          className={`h-full w-[calc(50%-0.3125rem)] rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.6)] sm:w-[calc(50%-0.375rem)] ${
            indicatorBarRef ? 'will-change-transform' : route === 'kolase' ? 'ml-auto' : ''
          }`}
        />
      </div>
    </nav>
  </div>
));
AppHeaderNav.displayName = 'AppHeaderNav';

export const App: React.FC = () => {
  useNativeTouchGuard();

  const [route, setRoute] = useState<AppRoute>(() => parseLocationToRouteState().route);
  const [kolaseContext, setKolaseContext] = useState<KolaseContextState>(() =>
    buildInitialKolaseContext(parseLocationToRouteState())
  );
  const [kolaseSelectionKey, setKolaseSelectionKey] = useState<number>(1);
  const [reportedLog, setReportedLog] = useState<Record<string, ReportedLogEntry>>({});

  // State Kolase (slot foto, keterangan, layout) disimpan di App.tsx agar persisten lintas tab
  const [kolaseGridType, setKolaseGridType] = useState<GridType>(() => loadSavedPreferences().grid);
  const [beforeSlots, setBeforeSlots] = useState<Array<LoadedPhotoSlot | null>>([]);
  const [afterSlots, setAfterSlots] = useState<Array<LoadedPhotoSlot | null>>([]);
  const [rowCaptions, setRowCaptions] = useState<[string, string, string]>(['', '', '']);
  const [isReportSubmitted, setIsReportSubmitted] = useState<boolean>(false);

  // Draft baru boleh disimpan setelah draft lama selesai dipulihkan, agar tidak tertimpa state kosong
  const [isDraftReady, setIsDraftReady] = useState(false);
  const draftSaveErrorShownRef = useRef(false);
  const kolaseContextRef = useRef(kolaseContext);
  kolaseContextRef.current = kolaseContext;

  const [guideOpen, setGuideOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [iosModalOpen, setIosModalOpen] = useState(false);
  const [isFadingOut, setIsFadingOut] = useState(false);

  const activeBlobUrlsRef = useRef<Set<string>>(new Set());
  const pendingRevokeTimersRef = useRef<Set<number>>(new Set());
  const slotsCleanupRef = useRef<{
    before: Array<LoadedPhotoSlot | null>;
    after: Array<LoadedPhotoSlot | null>;
  }>({ before: [], after: [] });
  slotsCleanupRef.current = { before: beforeSlots, after: afterSlots };

  const [toast, setToast] = useState<UnifiedToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Wadah dual-panel horizontal CSS Scroll-Snap + dua panel vertikal independen.
  // Tiap panel punya header sendiri agar ikut scroll native; header melayang hanya tampil saat geser antar-panel
  const fadeContainerRef = useRef<HTMLDivElement | null>(null);
  const dualPanelRef = useRef<HTMLElement | null>(null);
  const jadwalPanelRef = useRef<HTMLElement | null>(null);
  const kolasePanelRef = useRef<HTMLElement | null>(null);
  const jadwalHeaderRef = useRef<HTMLDivElement | null>(null);
  const kolaseHeaderRef = useRef<HTMLDivElement | null>(null);
  const floatingHeaderRef = useRef<HTMLDivElement | null>(null);
  const isHeaderFloatingRef = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const indicatorTrackRef = useRef<HTMLDivElement | null>(null);
  const indicatorBarRef = useRef<HTMLDivElement | null>(null);
  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;
  const programmaticSlideRef = useRef<{ target: AppRoute | null; timerId: number | null }>({
    target: null,
    timerId: null,
  });
  const isModalLocked = useIsAnyModalOpen();
  const [isDragLocked, setIsDragLocked] = useState(false);
  const isSwipeLockedRef = useRef(false);
  isSwipeLockedRef.current = isModalLocked || isDragLocked;

  const handleDragLockChange = useCallback((locked: boolean) => {
    setIsDragLocked(locked);
  }, []);

  const hasAnyStoredPhotos = beforeSlots.some(Boolean) || afterSlots.some(Boolean);
  const effectiveHasFilledPhotos = hasAnyStoredPhotos && !isReportSubmitted;

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback(
    (message: string, kind: KolaseToastKind = 'warning', durationMs = 3500) => {
      clearToastTimer();
      setToast({ message, kind });
      if (kind !== 'loading') {
        toastTimerRef.current = window.setTimeout(() => {
          setToast(null);
          toastTimerRef.current = null;
        }, durationMs);
      }
    },
    [clearToastTimer]
  );

  const dismissLoadingToast = useCallback(() => {
    setToast((prev) => (prev?.kind === 'loading' ? null : prev));
  }, []);

  const handleBeforeReloadFadeOut = useCallback(() => {
    setIsFadingOut(true);
  }, []);

  const handleCancelFadeOut = useCallback(() => {
    setIsFadingOut(false);
  }, []);

  const handleUpdateErrorToast = useCallback(
    (msg: string) => {
      showToast(msg, 'error', 4500);
    },
    [showToast]
  );

  const { isInstallable, isIOS, showInstallButton, install } = usePWAInstall();
  const {
    modalState,
    updatePhase,
    isCheckingUpdate,
    errorMsg,
    confirmUpdate,
    dismissUpdate,
    checkForUpdatesManual,
  } = useAppUpdater({
    suppressPrompt: effectiveHasFilledPhotos,
    onBeforeReloadFadeOut: handleBeforeReloadFadeOut,
    onCancelFadeOut: handleCancelFadeOut,
    onUpdateError: handleUpdateErrorToast,
  });

  // Validasi hasil pembaruan PWA pasca-reload dengan pengaman kedaluwarsa 30 detik
  useEffect(() => {
    const checkTimerId = window.setTimeout(() => {
      try {
        const rawUpdateState = window.sessionStorage.getItem(UPDATING_FROM_STORAGE_KEY);
        if (!rawUpdateState) return;
        window.sessionStorage.removeItem(UPDATING_FROM_STORAGE_KEY);

        const parsed = JSON.parse(rawUpdateState) as {
          version?: unknown;
          timestamp?: unknown;
        };
        if (
          typeof parsed?.version !== 'string' ||
          typeof parsed?.timestamp !== 'number' ||
          !Number.isFinite(parsed.timestamp)
        ) {
          return;
        }

        const elapsed = Date.now() - parsed.timestamp;
        if (elapsed < 0 || elapsed > UPDATE_VALIDATION_TTL_MS) {
          return;
        }

        if (parsed.version !== APP_VERSION) {
          showToast(`Aplikasi berhasil diperbarui ke v${APP_VERSION}!`, 'success', 4500);
        } else {
          showToast(
            'Pembaruan belum terpasang, masih versi lama. Silakan coba lagi.',
            'error',
            5000
          );
        }
      } catch {
        try {
          window.sessionStorage.removeItem(UPDATING_FROM_STORAGE_KEY);
        } catch {
          // Ignore storage errors
        }
      }
    }, 50);

    return () => {
      window.clearTimeout(checkTimerId);
    };
  }, [showToast]);

  // Pulihkan foto & keterangan yang belum selesai; isian baru dari user selalu diutamakan
  useEffect(() => {
    let cancelled = false;
    const initialContext = kolaseContextRef.current;
    const restoreDraft = async () => {
      const draft = await loadKolaseDraft().catch((error: unknown) => {
        console.warn('Gagal memuat draft kolase:', error);
        return null;
      });
      if (cancelled) {
        freeSlotArray([...(draft?.before ?? []), ...(draft?.after ?? [])]);
        return;
      }
      if (draft) {
        const mergeSlots =
          (saved: Array<LoadedPhotoSlot | null>) => (prev: Array<LoadedPhotoSlot | null>) =>
            saved.map((slot, idx) => prev[idx] ?? slot);
        setBeforeSlots(mergeSlots(draft.before));
        setAfterSlots(mergeSlots(draft.after));
        setRowCaptions((prev) => [
          prev[0] || draft.captions[0],
          prev[1] || draft.captions[1],
          prev[2] || draft.captions[2],
        ]);
        setIsReportSubmitted(draft.submitted);
        if (kolaseContextRef.current === initialContext) {
          setKolaseContext({ date: draft.date, shift: draft.shift, area: draft.area });
        }

        const label = `${draft.area || '-'} • ${draft.shift} • ${formatDateIndo(draft.date)}`;
        if (draft.failedPhotos > 0) {
          showToast(
            `Draft ${label} dipulihkan, tetapi ${draft.failedPhotos} foto gagal dimuat.`,
            'error',
            6000
          );
        } else if (draft.submitted) {
          showToast(
            `Kolase ${label} sudah pernah dikirim. Reset foto & keterangan bila sudah selesai.`,
            'warning',
            6000
          );
        } else {
          showToast(`Draft kolase ${label} dipulihkan.`, 'success', 4500);
        }
      }
      setIsDraftReady(true);
    };
    void restoreDraft();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Simpan draft setiap ada perubahan (tanpa jeda) karena aplikasi bisa ditutup paksa kapan saja
  useEffect(() => {
    if (!isDraftReady) return;
    saveKolaseDraft(
      {
        ...kolaseContext,
        captions: rowCaptions,
        submitted: isReportSubmitted,
        before: beforeSlots,
        after: afterSlots,
      },
      () => {
        if (draftSaveErrorShownRef.current) return;
        draftSaveErrorShownRef.current = true;
        showToast(
          'Draft gagal disimpan di HP ini. Jangan tutup aplikasi sebelum laporan dikirim.',
          'error',
          6000
        );
      }
    );
  }, [
    afterSlots,
    beforeSlots,
    isDraftReady,
    isReportSubmitted,
    kolaseContext,
    rowCaptions,
    showToast,
  ]);

  useEffect(() => {
    savePreferences({ grid: kolaseGridType });
  }, [kolaseGridType]);

  // Post-commit ObjectURL cleanup di level App.tsx: tidak pernah mencabut URL aktif saat pindah tab
  useEffect(() => {
    const nextUrls = new Set<string>([
      ...collectSlotBlobUrls(beforeSlots),
      ...collectSlotBlobUrls(afterSlots),
    ]);

    activeBlobUrlsRef.current.forEach((oldUrl) => {
      if (!nextUrls.has(oldUrl)) {
        const timerId = window.setTimeout(() => {
          pendingRevokeTimersRef.current.delete(timerId);
          try {
            URL.revokeObjectURL(oldUrl);
          } catch {
            // Ignore revoke errors
          }
        }, 120);
        pendingRevokeTimersRef.current.add(timerId);
      }
    });

    activeBlobUrlsRef.current = nextUrls;
  }, [beforeSlots, afterSlots]);

  const updateTabIndicator = useCallback((progress: number) => {
    const track = indicatorTrackRef.current;
    const bar = indicatorBarRef.current;
    if (!track || !bar) return;
    const clamped = Math.min(1, Math.max(0, progress));
    const maxShift = Math.max(0, track.clientWidth - bar.offsetWidth);
    bar.style.transform = `translate3d(${clamped * maxShift}px, 0, 0)`;
  }, []);

  const updateFloatingHeader = useCallback((forceFloating = false) => {
    const header = floatingHeaderRef.current;
    const dual = dualPanelRef.current;
    const jadwal = jadwalPanelRef.current;
    const kolase = kolasePanelRef.current;
    if (!header || !dual || !jadwal || !kolase || dual.clientWidth <= 0) return;

    const progress = Math.min(1, Math.max(0, dual.scrollLeft / dual.clientWidth));
    const distanceToSnap = Math.min(progress, 1 - progress) * dual.clientWidth;
    const shouldFloat = forceFloating || distanceToSnap > 1;

    if (shouldFloat) {
      const effectiveScroll = jadwal.scrollTop * (1 - progress) + kolase.scrollTop * progress;
      const headerY = -Math.min(effectiveScroll, header.offsetHeight);
      header.style.transform = `translate3d(0, ${headerY}px, 0)`;
    }
    if (shouldFloat === isHeaderFloatingRef.current) return;
    isHeaderFloatingRef.current = shouldFloat;
    header.style.visibility = shouldFloat ? 'visible' : 'hidden';
    [jadwalHeaderRef.current, kolaseHeaderRef.current].forEach((panelHeader) => {
      if (panelHeader) panelHeader.style.visibility = shouldFloat ? 'hidden' : 'visible';
    });
  }, []);

  const handlePanelVerticalScroll = useCallback(() => {
    if (isHeaderFloatingRef.current) updateFloatingHeader();
  }, [updateFloatingHeader]);

  const clearProgrammaticSlide = useCallback(() => {
    if (programmaticSlideRef.current.timerId !== null) {
      window.clearTimeout(programmaticSlideRef.current.timerId);
      programmaticSlideRef.current.timerId = null;
    }
    programmaticSlideRef.current.target = null;
  }, []);

  const slideToPanel = useCallback(
    (target: AppRoute, behavior: ScrollBehavior = 'smooth') => {
      const container = dualPanelRef.current;
      if (!container) return;

      clearProgrammaticSlide();
      if (behavior === 'smooth') {
        programmaticSlideRef.current.target = target;
        programmaticSlideRef.current.timerId = window.setTimeout(() => {
          programmaticSlideRef.current.target = null;
          programmaticSlideRef.current.timerId = null;
        }, 650);
      }

      const runScroll = () => {
        const currentContainer = dualPanelRef.current;
        if (!currentContainer) return;
        const targetLeft = target === 'kolase' ? currentContainer.clientWidth : 0;
        currentContainer.scrollTo({ left: targetLeft, behavior });
        if (behavior !== 'smooth') {
          updateTabIndicator(target === 'kolase' ? 1 : 0);
          updateFloatingHeader();
        }
      };

      if (behavior === 'smooth') {
        window.requestAnimationFrame(runScroll);
      } else {
        runScroll();
      }
    },
    [clearProgrammaticSlide, updateFloatingHeader, updateTabIndicator]
  );

  // Pengaman Safari iOS bfcache: pastikan kontainer fade-in tidak pernah terjebak transparan saat dipulihkan dari history cache
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted && fadeContainerRef.current) {
        fadeContainerRef.current.style.animation = 'none';
        fadeContainerRef.current.style.opacity = '1';
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  // Jalankan Storage Version Guard & pembersihan legacy key saat aplikasi dimuat, bersihkan memori hanya saat App unmount
  useEffect(() => {
    ensureStorageVersionGuard();
    return () => {
      clearProgrammaticSlide();
      clearToastTimer();
      pendingRevokeTimersRef.current.forEach((tid) => window.clearTimeout(tid));
      pendingRevokeTimersRef.current.clear();
      activeBlobUrlsRef.current.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke errors
        }
      });
      activeBlobUrlsRef.current.clear();
      slotsCleanupRef.current.before.forEach(disposeSlotCanvases);
      slotsCleanupRef.current.after.forEach(disposeSlotCanvases);
    };
  }, [clearProgrammaticSlide, clearToastTimer]);

  // Real-time Firestore + localStorage sync for reported shift badges
  useEffect(() => {
    const unsubscribe = subscribeToShiftReports(
      (merged) => setReportedLog(merged),
      (errMessage) => showToast(errMessage, 'error')
    );
    return () => unsubscribe();
  }, [showToast]);

  // Posisikan panel awal sebelum paint & jaga posisinya saat ukuran layar berubah
  useLayoutEffect(() => {
    const alignPanel = () => {
      const container = dualPanelRef.current;
      if (!container) return;
      const isKolase = routeRef.current === 'kolase';
      container.scrollLeft = isKolase ? container.clientWidth : 0;
      updateTabIndicator(isKolase ? 1 : 0);
      updateFloatingHeader();
    };
    alignPanel();
    window.addEventListener('resize', alignPanel);
    return () => window.removeEventListener('resize', alignPanel);
  }, [updateFloatingHeader, updateTabIndicator]);

  // Pastikan posisi scrollLeft, indikator, & transform header tetap sinkron setelah kunci horizontal (modal/drag) dilepas
  useLayoutEffect(() => {
    if (isModalLocked || isDragLocked) return;
    const container = dualPanelRef.current;
    if (!container) return;
    const isKolase = routeRef.current === 'kolase';
    const expectedLeft = isKolase ? container.clientWidth : 0;
    if (Math.abs(container.scrollLeft - expectedLeft) > 2) {
      container.scrollLeft = expectedLeft;
    }
    updateTabIndicator(isKolase ? 1 : 0);
    updateFloatingHeader();
  }, [isDragLocked, isModalLocked, updateFloatingHeader, updateTabIndicator]);

  useEffect(() => {
    const handleHashChange = () => {
      const parsed = parseLocationToRouteState();
      if (
        parsed.route === 'kolase' &&
        (parsed.date !== undefined || parsed.shift !== undefined || parsed.area !== undefined)
      ) {
        kolasePanelRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        setKolaseContext((prev) => {
          const nextDate = parsed.date || prev.date;
          const nextShift = parsed.shift || prev.shift;
          const nextArea =
            parsed.area !== undefined
              ? parsed.area
              : getAreaForDateAndShift(nextDate, nextShift);
          return {
            date: nextDate,
            shift: nextShift,
            area: nextArea,
          };
        });
        setKolaseSelectionKey((k) => k + 1);
      }
      routeRef.current = parsed.route;
      setRoute(parsed.route);
      slideToPanel(parsed.route, 'smooth');
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [slideToPanel]);

  useEffect(() => {
    document.title = route === 'kolase' ? 'Kolase Foto TPM' : 'Dashboard TPM Urea 1B';
  }, [route]);

  const handleDualPanelScroll = useCallback(() => {
    if (isSwipeLockedRef.current) return;
    const container = dualPanelRef.current;
    if (!container) return;
    const width = container.clientWidth;
    if (width <= 0) return;

    const progress = Math.min(1, Math.max(0, container.scrollLeft / width));
    updateTabIndicator(progress);
    updateFloatingHeader();

    const lockedTarget = programmaticSlideRef.current.target;
    if (lockedTarget) {
      const targetLeft = lockedTarget === 'kolase' ? width : 0;
      if (Math.abs(container.scrollLeft - targetLeft) <= 2) {
        clearProgrammaticSlide();
      } else {
        return;
      }
    }

    const nextRoute: AppRoute = progress >= 0.5 ? 'kolase' : 'jadwal';
    if (nextRoute !== routeRef.current) {
      routeRef.current = nextRoute;
      setRoute(nextRoute);
      const targetHash = nextRoute === 'kolase' ? '#kolase' : '#jadwal';
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  }, [clearProgrammaticSlide, updateFloatingHeader, updateTabIndicator]);

  const handlePanelTouchStart = useCallback(
    (e: React.TouchEvent) => {
      clearProgrammaticSlide();
      const touch = e.touches[0];
      swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
    },
    [clearProgrammaticSlide]
  );

  // Munculkan header melayang sebelum panel mulai bergeser ke samping agar tidak terlihat melompat
  const handlePanelTouchMove = useCallback(
    (e: React.TouchEvent) => {
      const start = swipeStartRef.current;
      if (!start) return;
      swipeStartRef.current = null;
      if (isSwipeLockedRef.current) return;
      const touch = e.touches[0];
      if (Math.abs(touch.clientX - start.x) > Math.abs(touch.clientY - start.y)) {
        updateFloatingHeader(true);
      }
    },
    [updateFloatingHeader]
  );

  const handlePanelTouchEnd = useCallback(() => {
    swipeStartRef.current = null;
    updateFloatingHeader();
  }, [updateFloatingHeader]);

  const navigateToJadwal = useCallback(() => {
    if (routeRef.current === 'jadwal') return;
    routeRef.current = 'jadwal';
    setRoute('jadwal');
    window.history.replaceState(null, '', '#jadwal');
    slideToPanel('jadwal', 'smooth');
  }, [slideToPanel]);

  const navigateToKolase = useCallback(
    (params?: { date: string; shift: ShiftName; area: string }) => {
      if (params) {
        // Ketuk kartu jadwal: pertahankan scroll jadwalPanelRef, gulir kolasePanelRef ke atas & geser mulus
        const search = new URLSearchParams({
          date: params.date,
          shift: params.shift,
          area: params.area,
        });
        window.history.replaceState(null, '', `#kolase?${search.toString()}`);
        setKolaseContext({
          date: params.date,
          shift: params.shift,
          area: params.area,
        });
        setKolaseSelectionKey((k) => k + 1);
        routeRef.current = 'kolase';
        setRoute('kolase');
        kolasePanelRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        slideToPanel('kolase', 'smooth');
        return;
      }

      if (routeRef.current === 'kolase') return;

      routeRef.current = 'kolase';
      setRoute('kolase');
      window.history.replaceState(null, '', '#kolase');
      slideToPanel('kolase', 'smooth');
    },
    [slideToPanel]
  );

  const handleSelectShiftFromDashboard = useCallback(
    (params: { date: string; shift: ShiftName; area: string }) => {
      navigateToKolase(params);
    },
    [navigateToKolase]
  );

  const handleOpenGuide = useCallback(() => {
    setGuideOpen(true);
  }, []);

  const handleReportSubmitted = useCallback(
    async (dateStr: string, shift: ShiftName, area: string) => {
      // Optimistic local React state update
      setReportedLog((prev) => ({
        ...prev,
        [`${dateStr}_${shift}`]: { area: area || '-', ts: Date.now() },
      }));
      const res = await publishShiftReport(dateStr, shift, area);
      if (!res.ok && res.errorMessage) {
        showToast(res.errorMessage, 'error');
      }
    },
    [showToast]
  );

  const handleReportUndo = useCallback(
    async (dateStr: string, shift: ShiftName): Promise<boolean> => {
      const key = `${dateStr}_${shift}`;
      setReportedLog((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      const res = await unpublishShiftReport(dateStr, shift);
      if (!res.ok) {
        if (res.errorMessage) {
          showToast(res.errorMessage, 'error');
        }
        return false;
      }
      return true;
    },
    [showToast]
  );

  const handleReportRestore = useCallback(
    async (dateStr: string, shift: ShiftName, previousEntry: ReportedLogEntry | null) => {
      if (!previousEntry) {
        await handleReportUndo(dateStr, shift);
        return;
      }
      setReportedLog((prev) => ({
        ...prev,
        [`${dateStr}_${shift}`]: previousEntry,
      }));
      const res = await publishShiftReport(dateStr, shift, previousEntry.area);
      if (!res.ok && res.errorMessage) {
        showToast(res.errorMessage, 'error');
      }
    },
    [handleReportUndo, showToast]
  );

  const handleKolaseDateChange = useCallback((newDate: string) => {
    setKolaseContext((prev) => ({
      date: newDate,
      shift: prev.shift,
      area: getAreaForDateAndShift(newDate, prev.shift),
    }));
  }, []);

  const handleKolaseShiftChange = useCallback((newShift: ShiftName) => {
    setKolaseContext((prev) => ({
      date: prev.date,
      shift: newShift,
      area: getAreaForDateAndShift(prev.date, newShift),
    }));
  }, []);

  const handleKolaseAreaChange = useCallback((area: string) => {
    setKolaseContext((prev) => ({
      ...prev,
      area,
    }));
  }, []);

  const handleInstallClick = async () => {
    if (isInstallable) {
      await install();
    } else if (isIOS) {
      setIosModalOpen(true);
    }
  };

  const handleCheckUpdate = useCallback(async () => {
    const result = await checkForUpdatesManual();
    if (result === 'update-available') {
      setChangelogOpen(false);
    } else if (result === 'up-to-date') {
      showToast('Aplikasi sudah versi terbaru', 'success');
    } else {
      showToast('Gagal cek update (mode offline)', 'warning');
    }
  }, [checkForUpdatesManual, showToast]);

  const renderPanelFooter = () => (
    <footer className="mt-1 flex w-full flex-col items-center gap-3 pt-2 text-center">
      {showInstallButton && (
        <button
          type="button"
          onClick={handleInstallClick}
          className="flex cursor-pointer items-center gap-2 rounded-full border border-sky-400/40 bg-gradient-to-br from-sky-500 to-sky-700 px-6 py-3 text-[15px] font-bold text-white shadow-[0_4px_14px_rgba(14,165,233,0.35)] transition active:scale-[0.96]"
        >
          <IconDownload className="h-5 w-5" /> Install Aplikasi
        </button>
      )}

      <div className="text-xs leading-[1.6] tracking-[0.2px] text-slate-300">
        <p>Dibuat untuk mempermudah laporan TPM Urea 1B</p>
        <p className="mt-0.5 font-medium text-slate-400">© 2026 — Developed by FIKRI</p>
        <button
          type="button"
          onClick={() => setChangelogOpen(true)}
          aria-label={`Lihat riwayat pembaruan Versi ${APP_VERSION}`}
          className="mt-1.5 inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-700/80 bg-slate-900 px-2.5 py-0.5 font-mono text-xs font-semibold tracking-tight text-sky-300 transition hover:border-sky-400/60 active:scale-95"
        >
          v{APP_VERSION}
        </button>
      </div>
    </footer>
  );

  return (
    <div
      className={`relative flex h-[calc(100dvh+env(safe-area-inset-bottom))] w-full max-w-[800px] flex-col overflow-hidden pl-[calc(14px+env(safe-area-inset-left))] pr-[calc(14px+env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] transition-opacity duration-200 ${
        isFadingOut ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <div ref={fadeContainerRef} className="app-fade-in relative min-h-0 w-full flex-1 overflow-hidden">
        {/* Header melayang: hanya tampil selama geser antar-panel */}
        <AppHeaderNav
          wrapperRef={floatingHeaderRef}
          indicatorTrackRef={indicatorTrackRef}
          indicatorBarRef={indicatorBarRef}
          route={route}
          onOpenGuide={handleOpenGuide}
          onNavigateJadwal={navigateToJadwal}
          onNavigateKolase={navigateToKolase}
        />

        {/* Wadah Dual-Panel CSS Scroll-Snap Horizontal dengan 2 Panel Scroll Vertikal Independen */}
        <main
          ref={dualPanelRef}
          onScroll={handleDualPanelScroll}
          onTouchStart={handlePanelTouchStart}
          onTouchMove={handlePanelTouchMove}
          onTouchEnd={handlePanelTouchEnd}
          onTouchCancel={handlePanelTouchEnd}
          className={`no-scrollbar grid h-full w-full grid-flow-col grid-rows-1 auto-cols-[100%] snap-x snap-mandatory overflow-y-hidden overscroll-x-contain ${
            isModalLocked || isDragLocked ? 'overflow-x-hidden' : 'overflow-x-auto'
          }`}
        >
          <section
            ref={jadwalPanelRef}
            onScroll={handlePanelVerticalScroll}
            aria-label="Panel Jadwal TPM"
            className="no-scrollbar h-full w-full snap-start snap-always overflow-y-auto overscroll-y-contain pb-[calc(16px+env(safe-area-inset-bottom))]"
          >
            <AppHeaderNav
              wrapperRef={jadwalHeaderRef}
              route="jadwal"
              onOpenGuide={handleOpenGuide}
              onNavigateJadwal={navigateToJadwal}
              onNavigateKolase={navigateToKolase}
            />
            <div className="flex flex-col gap-4">
              <DashboardView
                reportedLog={reportedLog}
                onSelectShift={handleSelectShiftFromDashboard}
                onUndoReport={handleReportUndo}
                onShowToast={showToast}
              />
              {renderPanelFooter()}
            </div>
          </section>

          <section
            ref={kolasePanelRef}
            onScroll={handlePanelVerticalScroll}
            aria-label="Panel Kolase Foto"
            className="no-scrollbar h-full w-full snap-start snap-always overflow-y-auto overscroll-y-contain pb-[calc(16px+env(safe-area-inset-bottom))]"
          >
            <AppHeaderNav
              wrapperRef={kolaseHeaderRef}
              route="kolase"
              onOpenGuide={handleOpenGuide}
              onNavigateJadwal={navigateToJadwal}
              onNavigateKolase={navigateToKolase}
            />
            <div className="flex flex-col gap-4">
              <KolaseView
                date={kolaseContext.date}
                shift={kolaseContext.shift}
                area={kolaseContext.area}
                selectionKey={kolaseSelectionKey}
                reportedLog={reportedLog}
                gridType={kolaseGridType}
                beforeSlots={beforeSlots}
                afterSlots={afterSlots}
                rowCaptions={rowCaptions}
                onGridTypeChange={setKolaseGridType}
                onBeforeSlotsChange={setBeforeSlots}
                onAfterSlotsChange={setAfterSlots}
                onRowCaptionsChange={setRowCaptions}
                onReportSubmittedStateChange={setIsReportSubmitted}
                onDateChange={handleKolaseDateChange}
                onShiftChange={handleKolaseShiftChange}
                onAreaChange={handleKolaseAreaChange}
                onReportSubmitted={handleReportSubmitted}
                onRestoreReport={handleReportRestore}
                onShowToast={showToast}
                onDismissLoadingToast={dismissLoadingToast}
                onDragLockChange={handleDragLockChange}
              />
              {renderPanelFooter()}
            </div>
          </section>
        </main>
      </div>

      <GuideModal isOpen={guideOpen} onClose={() => setGuideOpen(false)} />
      <ChangelogModal
        isOpen={changelogOpen}
        onClose={() => setChangelogOpen(false)}
        onCheckUpdate={handleCheckUpdate}
        isCheckingUpdate={isCheckingUpdate}
      />
      <IosInstallModal isOpen={iosModalOpen} onClose={() => setIosModalOpen(false)} />
      <ForceUpdateModal
        modalState={modalState}
        updatePhase={updatePhase}
        errorMsg={errorMsg}
        onConfirm={confirmUpdate}
        onDismiss={dismissUpdate}
      />
      <OfflineBanner />

      {toast &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role={toast.kind === 'warning' || toast.kind === 'error' ? 'alert' : 'status'}
            className={`modal-pop fixed bottom-[calc(24px+env(safe-area-inset-bottom))] left-1/2 z-[10050] flex w-[calc(100%-2rem)] max-w-[420px] -translate-x-1/2 items-center gap-3 rounded-xl border px-4 py-3 text-left text-[13px] font-semibold leading-snug shadow-[0_8px_24px_rgba(2,6,23,0.75)] backdrop-blur-md ${
              toast.kind === 'success'
                ? 'border-emerald-400/50 bg-emerald-950/95 text-emerald-200'
                : toast.kind === 'error'
                  ? 'border-rose-400/50 bg-rose-950/95 text-rose-200'
                  : 'border-amber-400/50 bg-amber-950/95 text-amber-200'
            }`}
          >
            {toast.kind === 'loading' ? (
              <IconLoader className="h-[22px] w-[22px] shrink-0 text-amber-400" />
            ) : toast.kind === 'success' ? (
              <IconCheck className="h-[22px] w-[22px] shrink-0 text-emerald-400" />
            ) : toast.kind === 'error' ? (
              <IconXCircle className="h-[22px] w-[22px] shrink-0 text-rose-400" />
            ) : (
              <IconAlertTriangle className="h-[22px] w-[22px] shrink-0 text-amber-400" />
            )}
            <span>{toast.message}</span>
          </div>,
          document.body
        )}
    </div>
  );
};

export default App;
