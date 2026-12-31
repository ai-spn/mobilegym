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

export const GamePage: React.FC = () => {
  const t = useAppStrings(strings, stringsEn);
  const { poolOnline, slots, activeSlot, busySlotId, setBusySlotId, refreshSlots, lastError, setLastError } =
    useGardenPool();
  const activeSlotId = useGardenStore((s) => s.activeSlotId);
  const setActiveSlotId = useGardenStore((s) => s.setActiveSlotId);
  const preferredRenderMode = useGardenStore((s) => s.preferredRenderMode);
  const refreshIntervalMs = useGardenStore((s) => s.refreshIntervalMs);

  const [screenTick, setScreenTick] = useState(0);
  const [textInput, setTextInput] = useState('');
  const [tapDot, setTapDot] = useState<{ x: number; y: number; ts: number } | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const isRunning = activeSlot?.status === 'running';
  const isStarting = activeSlot?.status === 'starting' || busySlotId === activeSlotId;

  // Auto-refresh screen image when running
  useEffect(() => {
    if (!isRunning || refreshIntervalMs <= 0) return;
    const id = window.setInterval(() => {
      setScreenTick((n) => n + 1);
    }, refreshIntervalMs);
    return () => window.clearInterval(id);
  }, [isRunning, refreshIntervalMs, activeSlotId]);

  const bumpScreen = useCallback(() => {
    window.setTimeout(() => setScreenTick((n) => n + 1), 220);
  }, []);

  const handleStart = async () => {
    setBusySlotId(activeSlotId);
    setLastError(null);
    try {
      await gardenApi.startSlot(activeSlotId, {
        url: DEFAULT_GAME_URL,
        renderType: preferredRenderMode,
      });
      await refreshSlots();
      setScreenTick((n) => n + 1);
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySlotId(null);
    }
  };

  const handleStop = async () => {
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

  const handleNavigate = async (url: string) => {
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
    if (!isRunning) return;
    try {
      await gardenApi.sendInput(activeSlotId, { type: 'reload' });
      bumpScreen();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleScreenPointerDown = async (e: React.PointerEvent<HTMLImageElement>) => {
    if (!isRunning || !imgRef.current) return;
    const rect = imgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    setTapDot({ x: rx * 100, y: ry * 100, ts: realNow() });
    try {
      await gardenApi.sendInput(activeSlotId, { type: 'click', x: rx, y: ry });
      bumpScreen();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleScroll = async (deltaY: number) => {
    if (!isRunning) return;
    try {
      await gardenApi.sendInput(activeSlotId, { type: 'wheel', deltaY });
      bumpScreen();
    } catch {}
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRunning || !textInput) return;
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
    if (!isRunning) return;
    try {
      await gardenApi.sendInput(activeSlotId, { type: 'key', key });
      bumpScreen();
    } catch {}
  };

  const snap = activeSlot?.snapshot;
  const screenSrc = isRunning
    ? `/api/garden/slots/${encodeURIComponent(activeSlotId)}/screen?quality=68&tick=${screenTick}`
    : '';

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0a161a] text-[#e2f5f2]">
      {/* Header + Slot Selector */}
      <div className="px-3 pt-2 pb-2 bg-[#0f1f24] border-b border-[#1e3a42] shrink-0">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold tracking-wide text-teal-300">{t.appName}</span>
            {poolOnline ? (
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                <IcOnline size={10} />
                {activeSlot?.bridgeDetail || t.statusStopped}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30">
                <IcOffline size={10} />
                {t.poolOffline}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {!isRunning ? (
              <button
                type="button"
                disabled={!poolOnline || isStarting}
                onClick={handleStart}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-500 text-slate-950 text-xs font-semibold disabled:opacity-40 active:scale-95"
              >
                <IcPlay size={12} />
                {isStarting ? t.statusStarting : t.startInstance}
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
                  onClick={handleStop}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs font-medium active:scale-95"
                >
                  <IcStop size={11} />
                  {t.stopInstance}
                </button>
              </>
            )}
          </div>
        </div>

        {/* 4 Account Slots Switcher */}
        <div className="grid grid-cols-4 gap-1.5">
          {(slots.length > 0
            ? slots
            : [
                { id: 'slot-1', name: '账号 1', status: 'stopped', bridgeState: 'idle' },
                { id: 'slot-2', name: '账号 2', status: 'stopped', bridgeState: 'idle' },
                { id: 'slot-3', name: '账号 3', status: 'stopped', bridgeState: 'idle' },
                { id: 'slot-4', name: '账号 4', status: 'stopped', bridgeState: 'idle' },
              ]
          ).map((slot) => {
            const selected = slot.id === activeSlotId;
            const dotColor =
              slot.bridgeState === 'connected'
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
        {isRunning && (
          <div className="flex items-center gap-1.5 mt-2">
            <button
              type="button"
              onClick={() => void gardenApi.sendInput(activeSlotId, { type: 'back' }).then(bumpScreen)}
              className="px-2 py-1 rounded bg-[#142a31] text-[10px] text-slate-300 border border-[#1f3d46] flex items-center gap-1"
            >
              <IcBack size={10} />
            </button>
            <button
              type="button"
              onClick={() => void handleNavigate(DEFAULT_GAME_URL)}
              className="px-2 py-1 rounded bg-[#142a31] text-[10px] text-teal-300 border border-[#1f3d46] flex items-center gap-1"
            >
              <IcGame size={10} />
              {t.goGamePage}
            </button>
            <button
              type="button"
              onClick={() => void handleNavigate(DEFAULT_HOME_URL)}
              className="px-2 py-1 rounded bg-[#142a31] text-[10px] text-slate-300 border border-[#1f3d46] flex items-center gap-1"
            >
              <IcHome size={10} />
              {t.goHomePage}
            </button>
            <div className="flex-1" />
            <button
              type="button"
              onClick={() => void handleScroll(-260)}
              className="p-1 rounded bg-[#142a31] text-slate-300 border border-[#1f3d46]"
              title="向上滚动"
            >
              <IcUp size={11} />
            </button>
            <button
              type="button"
              onClick={() => void handleScroll(260)}
              className="p-1 rounded bg-[#142a31] text-slate-300 border border-[#1f3d46]"
              title="向下滚动"
            >
              <IcDown size={11} />
            </button>
          </div>
        )}
      </div>

      {/* Live Game Screen Canvas */}
      <div className="flex-1 min-h-0 relative bg-[#071013] flex items-center justify-center overflow-hidden">
        {!poolOnline ? (
          <div className="px-6 text-center">
            <IcOffline size={32} className="mx-auto mb-2 text-rose-400" />
            <div className="text-sm font-medium text-rose-200 mb-1">{t.poolOffline}</div>
            <div className="text-xs text-slate-400">{t.poolOfflineHint}</div>
            {lastError && <div className="mt-2 text-[10px] text-rose-400/80 break-all">{lastError}</div>}
          </div>
        ) : !isRunning ? (
          <div className="px-6 text-center">
            <div className="w-12 h-12 rounded-2xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center mx-auto mb-3 text-teal-300">
              <IcGame size={24} />
            </div>
            <div className="text-sm font-medium text-teal-100 mb-1">{t.notStartedTitle}</div>
            <div className="text-xs text-slate-400 mb-4 leading-relaxed">{t.notStartedDesc}</div>
            <button
              type="button"
              disabled={isStarting}
              onClick={handleStart}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-500 text-slate-950 text-xs font-semibold shadow-lg shadow-teal-900/40 active:scale-95 disabled:opacity-50"
            >
              <IcPlay size={13} />
              {isStarting ? t.statusStarting : `${t.startInstance} ${activeSlot?.name ?? activeSlotId}`}
            </button>
            {lastError && <div className="mt-3 text-[11px] text-rose-400">{lastError}</div>}
          </div>
        ) : (
          <div className="relative w-full h-full flex items-center justify-center">
            <img
              ref={imgRef}
              src={screenSrc}
              alt="Live Game Screen"
              onPointerDown={handleScreenPointerDown}
              draggable={false}
              className="max-w-full max-h-full object-contain select-none cursor-crosshair"
            />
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
      {isRunning && (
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

      {/* Keyboard Input Bar (for typing credentials / verification codes into the real game) */}
      {isRunning && (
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
