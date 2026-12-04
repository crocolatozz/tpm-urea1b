import React from 'react';
import { createPortal } from 'react-dom';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="status"
      className="fixed bottom-[calc(16px+env(safe-area-inset-bottom))] left-[calc(16px+env(safe-area-inset-left))] z-[9980] flex items-center gap-2 rounded-lg border border-amber-400/45 bg-slate-900/95 px-3 py-1.5 text-xs font-semibold text-amber-300 shadow-lg backdrop-blur-sm"
    >
      <span className="h-2 w-2 rounded-full bg-amber-400" />
      Mode Offline — Jadwal &amp; Kolase tetap aktif
    </div>,
    document.body
  );
};
