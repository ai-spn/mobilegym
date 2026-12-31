import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStrings } from '../../../os/useAppStrings';
import { realNow } from '../../../os/TimeService';
import { strings } from '../res/strings';
import { stringsEn } from '../res/strings.en';
import {
  IcPlay,
  IcStop,
  IcRefresh,
  IcHome,
  IcGame,
  IcSend,
  IcBack,
  IcLeft,
  IcRight,
  IcUp,
  IcDown,
  IcOnline,
  IcOffline,
} from '../res/icons';
import { useGardenPool } from '../context/GardenPoolContext';
import { useGardenStore } from '../state';
import { gardenApi } from '../api';
import { DEFAULT_GAME_URL, DEFAULT_HOME_URL } from '../constants';

function formatCompact(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '--';
  if (val >= 10000) return `${(val / 10000).toFixed(1)}万`;
  return String(val);
}

const FALLBACK_SLOTS = [
  { id: 'slot-1', name: '账号 1', status: 'stopped', bridgeState: 'idle' },
  { id: 'slot-2', name: '账号 2', status: 'stopped', bridgeState: 'idle' },
  { id: 'slot-3', name: '账号 3', status: 'stopped', bridgeState: 'idle' },
  { id: 'slot-4', name: '账号 4', status: 'stopped', bridgeState: 'idle' },
] as const;

export const GamePage: React.FC = () => {
  const t = useAppStrings(strings, stringsEn);
  const {
    poolOnline,
    slots,
    activeSlot,
    busySlotId,
    setBusySlotId,
    refreshSlots,
    lastError,
    setLastError,
    proxyStates,
    openProxySlot,
    closeProxySlot,
    registerProxyIframe,
  } = useGardenPool();

  const activeSlotId = useGardenStore((s) => s.activeSlotId);
  const setActiveSlotId = useGardenStore((s) => s.setActiveSlotId);
  const engineMode = useGardenStore((s) => s.engineMode);
  const setEngineMode = useGardenStore((s) => s.setEngineMode);
  const preferredRenderMode = useGardenStore((s) => s.preferredRenderMode);
  const refreshIntervalMs = useGardenStore((s) => s.refreshIntervalMs);

  const [screenTick, setScreenTick] = useState(0);
  const [proxyReloadKey, setProxyReloadKey] = useState(0);
  const [textInput, setTextInput] = useState('');
  const [deviceMode, setDeviceMode] = useState<'phone' | 'ipad' | 'ipad-landscape'>(() => {
    const simDev = (window as unknown as { __SIM_DEVICE__?: { getMode?: () => string } }).__SIM_DEVICE__;
    const m = simDev?.getMode?.();
    return m === 'ipad' || m === 'ipad-landscape' ? m : 'phone';
  });
  const [tapDot, setTapDot] = useState<{ x: number; y: number; ts: number } | null>(null);
  const [dragLine, setDragLine] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    rx: number;
    ry: number;
  } | null>(null);
  const lastWheelAtRef = useRef(0);

  const isProxyMode = engineMode === 'proxy';
  const proxyRuntime = proxyStates[activeSlotId];
  const isProxyLoaded = Boolean(proxyRuntime?.loaded && proxyRuntime.url);

  const isPoolRunning = activeSlot?.status === 'running';
  const isPoolStarting = activeSlot?.status === 'starting' || busySlotId === activeSlotId;
  const isActiveReady = isProxyMode ? isProxyLoaded : isPoolRunning;

  // Auto-refresh screen image in Scheme A (pool mode)
  useEffect(() => {
    if (isProxyMode || !isPoolRunning || refreshIntervalMs <= 0) return;
    const id = window.setInterval(() => {
      setScreenTick((n) => n + 1);
    }, refreshIntervalMs);
    return () => window.clearInterval(id);
  }, [isProxyMode, isPoolRunning, refreshIntervalMs, activeSlotId]);

  const bumpScreen = useCallback(() => {
    window.setTimeout(() => setScreenTick((n) => n + 1), 220);
  }, []);

  const handleSwitchDeviceMode = async (mode: 'phone' | 'ipad' | 'ipad-landscape') => {
    setDeviceMode(mode);
    const simDev = (window as unknown as { __SIM_DEVICE__?: { setMode?: (m: string) => void } }).__SIM_DEVICE__;
    simDev?.setMode?.(mode);
    if (poolOnline) {
      try {
        await gardenApi.setViewport(activeSlotId, mode);
        if (!isProxyMode && isPoolRunning) {
          bumpScreen();
        }
      } catch {}
    }
  };

  // ---- Scheme A handlers ----
  const handleStartPool = async () => {
    setBusySlotId(activeSlotId);
    setLastError(null);
    try {
      await gardenApi.startSlot(activeSlotId, {
        url: DEFAULT_GAME_URL,
        renderType: preferredRenderMode,
        viewportPreset: deviceMode,
      });
      await refreshSlots();
      setScreenTick((n) => n + 1);
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySlotId(null);
    }
  };

  const handleStopPool = async () => {
    setBusySlotId(activeSlotId);
    try {
      await gardenApi.stopSlot(activeSlotId);
      await refreshSlots();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySlotId(null);
    }
  };

  const handleNavigatePool = async (url: string) => {
    setBusySlotId(activeSlotId);
    try {
      await gardenApi.navigateSlot(activeSlotId, url, preferredRenderMode);
      await refreshSlots();
      bumpScreen();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySlotId(null);
    }
  };

  const handleReload = async () => {
    if (isProxyMode) {
      if (!isProxyLoaded) return;
      setProxyReloadKey((k) => k + 1);
      return;
    }
    if (!isPoolRunning) return;
    try {
      await gardenApi.sendInput(activeSlotId, { type: 'reload' });
      bumpScreen();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  // ---- Scheme B handlers ----
  const handleOpenProxy = (subPath: '/game/xjskp' | '/' = '/game/xjskp') => {
    const url = gardenApi.buildProxyUrl(activeSlotId, subPath, preferredRenderMode);
    openProxySlot(activeSlotId, url);
    setProxyReloadKey((k) => k + 1);
  };

  const getRelativePoint = (clientX: number, clientY: number) => {
    const el = imgRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const rx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { rx, ry };
  };

  const handleScreenPointerDown = (e: React.PointerEvent<HTMLImageElement>) => {
    if (!isPoolRunning) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    dragStartRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      rx: pt.rx,
      ry: pt.ry,
    };
    setDragLine(null);
  };

  const handleScreenPointerMove = (e: React.PointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    const dx = e.clientX - start.clientX;
    const dy = e.clientY - start.clientY;
    if (Math.hypot(dx, dy) < 8) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;
    setDragLine({
      x1: start.rx * 100,
      y1: start.ry * 100,
      x2: pt.rx * 100,
      y2: pt.ry * 100,
    });
  };

  const handleScreenPointerUp = async (e: React.PointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    dragStartRef.current = null;
    setDragLine(null);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    const pt = getRelativePoint(e.clientX, e.clientY);
    if (!pt) return;
    const dist = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);

    try {
      if (dist < 8) {
        setTapDot({ x: pt.rx * 100, y: pt.ry * 100, ts: realNow() });
        await gardenApi.sendInput(activeSlotId, { type: 'click', x: pt.rx, y: pt.ry });
      } else {
        await gardenApi.sendInput(activeSlotId, {
          type: 'drag',
          fromX: start.rx,
          fromY: start.ry,
          toX: pt.rx,
          toY: pt.ry,
          steps: 10,
        });
      }
      bumpScreen();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleScreenPointerCancel = (e: React.PointerEvent<HTMLImageElement>) => {
    const start = dragStartRef.current;
    if (start && start.pointerId === e.pointerId) {
      dragStartRef.current = null;
      setDragLine(null);
    }
  };

  const handleScreenWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!isPoolRunning) return;
    const now = realNow();
    if (now - lastWheelAtRef.current < 120) return;
    lastWheelAtRef.current = now;
    const deltaX = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
    const deltaY = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
    void gardenApi
      .sendInput(activeSlotId, { type: 'wheel', deltaX, deltaY })
      .then(bumpScreen)
      .catch(() => {});
  };

  const handleScroll = async (deltaX: number, deltaY: number) => {
    if (!isPoolRunning) return;
    try {
      await gardenApi.sendInput(activeSlotId, { type: 'wheel', deltaX, deltaY });
      bumpScreen();
    } catch {}
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPoolRunning || !textInput) return;
    const value = textInput;
    setTextInput('');
    try {
      await gardenApi.sendInput(activeSlotId, { type: 'type', text: value });
      bumpScreen();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSendKey = async (key: string) => {
    if (!isPoolRunning) return;
    try {
      await gardenApi.sendInput(activeSlotId, { type: 'key', key });
      bumpScreen();
    } catch {}
  };

  const snap = isProxyMode ? proxyRuntime?.snapshot : activeSlot?.snapshot;
  const statusDetail = isProxyMode
    ? proxyRuntime?.bridgeDetail || t.statusStopped
    : activeSlot?.bridgeDetail || t.statusStopped;

  const screenSrc =
    !isProxyMode && isPoolRunning
      ? `/api/garden/slots/${encodeURIComponent(activeSlotId)}/screen?quality=68&tick=${screenTick}`
      : '';

  const slotList = slots.length > 0 ? slots : FALLBACK_SLOTS;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0a161a] text-[#e2f5f2]">
      {/* Header + Engine Switcher + Slot Selector */}
      <div className="px-3 pt-2 pb-2 bg-[#0f1f24] border-b border-[#1e3a42] shrink-0">
        <div className="flex items-center justify-between gap-1 mb-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-semibold tracking-wide text-teal-300 shrink-0">{t.appName}</span>
            {poolOnline ? (
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 truncate">
                <IcOnline size={10} className="shrink-0" />
                <span className="truncate">{statusDetail}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0">
                <IcOffline size={10} />
                {t.poolOffline}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!isActiveReady ? (
              <button
                type="button"
                disabled={!poolOnline || (!isProxyMode && isPoolStarting)}
                onClick={isProxyMode ? () => handleOpenProxy('/game/xjskp') : handleStartPool}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-500 text-slate-950 text-xs font-semibold disabled:opacity-40 active:scale-95"
              >
                <IcPlay size={12} />
                {isProxyMode
                  ? t.proxyLoadBtn
                  : isPoolStarting
                    ? t.statusStarting
                    : t.startInstance}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleReload}
                  className="p-1.5 rounded-lg bg-[#162d34] text-teal-200 border border-[#244750] active:scale-95"
                  title={t.reloadPage}
                >
                  <IcRefresh size={13} />
                </button>
                <button
                  type="button"
                  onClick={isProxyMode ? () => closeProxySlot(activeSlotId) : handleStopPool}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-medium active:scale-95"
                >
                  <IcStop size={11} />
                  {isProxyMode ? t.proxyCloseBtn : t.stopInstance}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Scheme A / Scheme B Engine Toggle + Phone / iPad Mode Toggle */}
        <div className="flex items-center gap-1.5 mb-2">
          <div className="grid grid-cols-2 gap-1 flex-1">
            <button
              type="button"
              onClick={() => setEngineMode('pool')}
              className={`py-1 px-1.5 rounded-lg text-[10px] font-semibold border transition-colors truncate ${
                engineMode === 'pool'
                  ? 'bg-teal-500/25 text-teal-200 border-teal-400/60'
                  : 'bg-[#12262c] text-slate-400 border-[#1d3941]'
              }`}
            >
              {t.enginePool}
            </button>
            <button
              type="button"
              onClick={() => setEngineMode('proxy')}
              className={`py-1 px-1.5 rounded-lg text-[10px] font-semibold border transition-colors truncate ${
                engineMode === 'proxy'
                  ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400/60'
                  : 'bg-[#12262c] text-slate-400 border-[#1d3941]'
              }`}
            >
              {t.engineProxy}
            </button>
          </div>
          <div className="flex items-center gap-0.5 bg-[#0b181c] p-0.5 rounded-lg border border-[#1d3941] shrink-0">
            {(
              [
                { id: 'phone', label: '手机' },
                { id: 'ipad', label: 'iPad竖' },
                { id: 'ipad-landscape', label: 'iPad横' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => void handleSwitchDeviceMode(opt.id)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors ${
                  deviceMode === opt.id
                    ? 'bg-teal-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-teal-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* 4 Account Slots Switcher */}
        <div className="grid grid-cols-4 gap-1.5">
          {slotList.map((slot) => {
            const selected = slot.id === activeSlotId;
            const pState = proxyStates[slot.id];
            const dotColor = isProxyMode
              ? pState?.bridgeState === 'connected'
                ? 'bg-cyan-400'
                : pState?.loaded
                  ? 'bg-emerald-400'
                  : 'bg-slate-600'
              : slot.bridgeState === 'connected'
                ? 'bg-teal-400'
                : slot.status === 'running'
                  ? 'bg-emerald-400'
                  : slot.status === 'starting'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-slate-600';
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => {
                  setActiveSlotId(slot.id);
                  setScreenTick((n) => n + 1);
                }}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-1 rounded-lg text-[11px] font-medium border transition-colors ${
                  selected
                    ? 'bg-teal-500/20 text-teal-200 border-teal-400/60'
                    : 'bg-[#12262c] text-slate-400 border-[#1d3941]'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                <span className="truncate">{slot.name}</span>
              </button>
            );
          })}
        </div>

        {/* Quick Nav Row */}
        {isActiveReady && (
          <div className="flex items-center gap-1.5 mt-2">
            {!isProxyMode && (
              <button
                type="button"
                onClick={() => void gardenApi.sendInput(activeSlotId, { type: 'back' }).then(bumpScreen)}
                className="px-2 py-1 rounded bg-[#142a31] text-[10px] text-slate-300 border border-[#1f3d46] flex items-center gap-1"
              >
                <IcBack size={10} />
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                isProxyMode
                  ? handleOpenProxy('/game/xjskp')
                  : void handleNavigatePool(DEFAULT_GAME_URL)
              }
              className="px-2 py-1 rounded bg-[#142a31] text-[10px] text-teal-300 border border-[#1f3d46] flex items-center gap-1"
            >
              <IcGame size={10} />
              {t.goGamePage}
            </button>
            <button
              type="button"
              onClick={() =>
                isProxyMode
                  ? handleOpenProxy('/')
                  : void handleNavigatePool(DEFAULT_HOME_URL)
              }
              className="px-2 py-1 rounded bg-[#142a31] text-[10px] text-slate-300 border border-[#1f3d46] flex items-center gap-1"
            >
              <IcHome size={10} />
              {t.goHomePage}
            </button>
            <div className="flex-1" />
            {!isProxyMode && (
              <>
                <button
                  type="button"
                  onClick={() => void handleScroll(-220, 0)}
                  className="p-1 rounded bg-[#142a31] text-slate-300 border border-[#1f3d46]"
                  title="向左滚动"
                >
                  <IcLeft size={11} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleScroll(220, 0)}
                  className="p-1 rounded bg-[#142a31] text-slate-300 border border-[#1f3d46]"
                  title="向右滚动"
                >
                  <IcRight size={11} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleScroll(0, -260)}
                  className="p-1 rounded bg-[#142a31] text-slate-300 border border-[#1f3d46]"
                  title="向上滚动"
                >
                  <IcUp size={11} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleScroll(0, 260)}
                  className="p-1 rounded bg-[#142a31] text-slate-300 border border-[#1f3d46]"
                  title="向下滚动"
                >
                  <IcDown size={11} />
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Main Content Area: Scheme A (Live Screenshot) OR Scheme B (Same-Origin Reverse Proxy iframe) */}
      <div
        onWheel={handleScreenWheel}
        className="flex-1 min-h-0 relative bg-[#071013] flex items-center justify-center overflow-hidden"
      >
        {!poolOnline ? (
          <div className="px-6 text-center">
            <IcOffline size={32} className="mx-auto mb-2 text-rose-400" />
            <div className="text-sm font-medium text-rose-200 mb-1">{t.poolOffline}</div>
            <div className="text-xs text-slate-400">{t.poolOfflineHint}</div>
            {lastError && <div className="mt-2 text-[10px] text-rose-400/80 break-all">{lastError}</div>}
          </div>
        ) : isProxyMode ? (
          /* Scheme B: Keep loaded slot iframes alive so switching slots/tabs preserves game state */
          <>
            {!isProxyLoaded && (
              <div className="px-6 text-center">
                <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center mx-auto mb-3 text-cyan-300">
                  <IcGame size={24} />
                </div>
                <div className="text-sm font-medium text-cyan-100 mb-1">{t.engineProxy}</div>
                <div className="text-xs text-slate-400 mb-4 leading-relaxed">{t.proxyOpenHint}</div>
                <button
                  type="button"
                  onClick={() => handleOpenProxy('/game/xjskp')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-semibold shadow-lg active:scale-95"
                >
                  <IcPlay size={13} />
                  {t.proxyLoadBtn} ({activeSlot?.name ?? activeSlotId})
                </button>
              </div>
            )}
            {Object.entries(proxyStates).map(([slotId, pState]) => {
              if (!pState.loaded || !pState.url) return null;
              const isCurrent = slotId === activeSlotId;
              return (
                <iframe
                  key={`${slotId}-${isCurrent ? proxyReloadKey : 0}`}
                  ref={(el) => registerProxyIframe(slotId, el)}
                  src={pState.url}
                  title={`Garden Proxy ${slotId}`}
                  className={`w-full h-full border-0 bg-white ${isCurrent ? 'block' : 'hidden'}`}
                  allow="autoplay; fullscreen; clipboard-read; clipboard-write"
                />
              );
            })}
          </>
        ) : !isPoolRunning ? (
          <div className="px-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center mx-auto mb-3 text-teal-300">
              <IcGame size={24} />
            </div>
            <div className="text-sm font-medium text-teal-100 mb-1">{t.notStartedTitle}</div>
            <div className="text-xs text-slate-400 mb-4 leading-relaxed">{t.notStartedDesc}</div>
            <button
              type="button"
              disabled={isPoolStarting}
              onClick={handleStartPool}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-500 text-slate-950 text-xs font-semibold shadow-lg shadow-teal-900/40 active:scale-95 disabled:opacity-50"
            >
              <IcPlay size={13} />
              {isPoolStarting ? t.statusStarting : `${t.startInstance} ${activeSlot?.name ?? activeSlotId}`}
            </button>
            {lastError && <div className="mt-3 text-[11px] text-rose-400">{lastError}</div>}
          </div>
        ) : (
          <div className="relative w-full h-full flex items-center justify-center touch-none">
            <img
              ref={imgRef}
              src={screenSrc}
              alt="Live Game Screen"
              onPointerDown={handleScreenPointerDown}
              onPointerMove={handleScreenPointerMove}
              onPointerUp={handleScreenPointerUp}
              onPointerCancel={handleScreenPointerCancel}
              draggable={false}
              className="max-w-full max-h-full object-contain select-none cursor-grab active:cursor-grabbing touch-none"
            />
            {dragLine && (
              <svg
                className="pointer-events-none absolute inset-0 w-full h-full"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                <line
                  x1={dragLine.x1}
                  y1={dragLine.y1}
                  x2={dragLine.x2}
                  y2={dragLine.y2}
                  stroke="#2dd4bf"
                  strokeWidth="0.9"
                  strokeDasharray="2 1.5"
                />
                <circle cx={dragLine.x1} cy={dragLine.y1} r="1.4" fill="#2dd4bf" />
                <circle cx={dragLine.x2} cy={dragLine.y2} r="1.8" fill="#5eead4" />
              </svg>
            )}
            {tapDot && (
              <span
                key={tapDot.ts}
                style={{ left: `${tapDot.x}%`, top: `${tapDot.y}%` }}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 border-teal-300 bg-teal-400/30 animate-ping"
              />
            )}
          </div>
        )}
      </div>

      {/* Resource Snapshot Bar */}
      {isActiveReady && (
        <div className="px-2.5 py-1.5 bg-[#0e1e23] border-t border-[#1c363e] grid grid-cols-5 gap-1 text-center shrink-0">
          <div>
            <div className="text-[9px] text-slate-400">{t.resCoins}</div>
            <div className="text-[11px] font-semibold text-amber-300">{formatCompact(snap?.coins)}</div>
          </div>
          <div>
            <div className="text-[9px] text-slate-400">{t.resFlowerCoin}</div>
            <div className="text-[11px] font-semibold text-teal-300">{formatCompact(snap?.flowerCoin)}</div>
          </div>
          <div>
            <div className="text-[9px] text-slate-400">{t.resWater}</div>
            <div className="text-[11px] font-semibold text-sky-300">{formatCompact(snap?.waterDrops)}</div>
          </div>
          <div>
            <div className="text-[9px] text-slate-400">{t.resSpeed}</div>
            <div className="text-[11px] font-semibold text-violet-300">{formatCompact(snap?.speedCards)}</div>
          </div>
          <div>
            <div className="text-[9px] text-slate-400">{t.resLands}</div>
            <div className="text-[11px] font-semibold text-emerald-300">
              {snap?.ripeLands ?? '--'}/{snap?.emptyLands ?? '--'}/{snap?.totalLands ?? '--'}
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Input Bar (Scheme A only; Scheme B accepts direct iframe input) */}
      {!isProxyMode && isPoolRunning && (
        <form
          onSubmit={handleSendText}
          data-keep-keyboard="true"
          className="px-2.5 py-1.5 bg-[#0c1a1f] border-t border-[#1a323a] flex items-center gap-1.5 shrink-0"
        >
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={t.inputPlaceholder}
            className="flex-1 min-w-0 bg-[#13282f] border border-[#21424c] rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 outline-none focus:border-teal-400"
          />
          <button
            type="submit"
            disabled={!textInput}
            className="px-2.5 py-1.5 rounded-lg bg-teal-500/20 text-teal-200 border border-teal-500/40 text-xs font-medium disabled:opacity-40 inline-flex items-center gap-1"
          >
            <IcSend size={11} />
            {t.sendText}
          </button>
          <button
            type="button"
            onClick={() => void handleSendKey('Enter')}
            className="px-2 py-1.5 rounded-lg bg-[#162d34] text-slate-300 border border-[#244750] text-[11px]"
          >
            {t.sendEnter}
          </button>
        </form>
      )}
    </div>
  );
};
