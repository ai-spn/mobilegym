import React from 'react';
import { useAppStrings } from '../../../os/useAppStrings';
import { strings } from '../res/strings';
import { stringsEn } from '../res/strings.en';
import { IcPlay, IcStop, IcTrash } from '../res/icons';
import { useGardenPool } from '../context/GardenPoolContext';
import { useGardenStore } from '../state';
import { REFRESH_INTERVAL_OPTIONS, RENDER_MODE_OPTIONS, DEFAULT_GAME_URL } from '../constants';
import { gardenApi } from '../api';

export const SettingsPage: React.FC = () => {
  const t = useAppStrings(strings, stringsEn);
  const { slots, health, poolOnline, busySlotId, setBusySlotId, refreshSlots, setLastError, closeProxySlot } =
    useGardenPool();
  const engineMode = useGardenStore((s) => s.engineMode);
  const setEngineMode = useGardenStore((s) => s.setEngineMode);
  const preferredRenderMode = useGardenStore((s) => s.preferredRenderMode);
  const setPreferredRenderMode = useGardenStore((s) => s.setPreferredRenderMode);
  const refreshIntervalMs = useGardenStore((s) => s.refreshIntervalMs);
  const setRefreshIntervalMs = useGardenStore((s) => s.setRefreshIntervalMs);
  const setActiveSlotId = useGardenStore((s) => s.setActiveSlotId);

  const handleToggleSlot = async (slotId: string, running: boolean) => {
    setBusySlotId(slotId);
    try {
      if (running) {
        await gardenApi.stopSlot(slotId);
      } else {
        await gardenApi.startSlot(slotId, {
          url: DEFAULT_GAME_URL,
          renderType: preferredRenderMode,
        });
      }
      await refreshSlots();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySlotId(null);
    }
  };

  const handleClearProfile = async (slotId: string) => {
    setBusySlotId(slotId);
    try {
      closeProxySlot(slotId);
      await gardenApi.clearProfile(slotId);
      await refreshSlots();
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusySlotId(null);
    }
  };

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto bg-[#0a161a] text-[#e2f5f2] px-3.5 py-3 space-y-4"
      data-scroll-container="settings.list"
      data-scroll-direction="vertical"
    >
      <div>
        <div className="text-sm font-semibold text-teal-200">{t.settingsTitle}</div>
        <div className="text-[10px] text-slate-400 mt-0.5">
          {poolOnline
            ? `Chrome: ${health?.chromeExists ? 'OK' : 'Missing'} · Proxy: ${health?.proxyEnabled ? 'ON' : 'OFF'} · Bridge: ${health?.bridgeLoaded ? 'OK' : 'OFF'}`
            : t.poolOfflineHint}
        </div>
      </div>

      {/* Scheme A / Scheme B Engine Mode */}
      <div>
        <div className="text-xs font-semibold text-teal-200 mb-2">{t.engineModeTitle}</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setEngineMode('pool')}
            className={`p-2.5 rounded-xl border text-left ${
              engineMode === 'pool'
                ? 'bg-teal-500/20 border-teal-400/60 text-teal-100'
                : 'bg-[#0f2026] border-[#1d3941] text-slate-400'
            }`}
          >
            <div className="text-xs font-semibold">{t.enginePool}</div>
            <div className="text-[10px] opacity-75 mt-0.5 leading-snug">{t.enginePoolDesc}</div>
          </button>
          <button
            type="button"
            onClick={() => setEngineMode('proxy')}
            className={`p-2.5 rounded-xl border text-left ${
              engineMode === 'proxy'
                ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-100'
                : 'bg-[#0f2026] border-[#1d3941] text-slate-400'
            }`}
          >
            <div className="text-xs font-semibold">{t.engineProxy}</div>
            <div className="text-[10px] opacity-75 mt-0.5 leading-snug">{t.engineProxyDesc}</div>
          </button>
        </div>
      </div>

      {/* 4 Slots Management */}
      <div className="space-y-2">
        {slots.map((slot) => {
          const running = slot.status === 'running';
          const busy = busySlotId === slot.id || slot.status === 'starting';
          return (
            <div
              key={slot.id}
              className="p-3 rounded-xl bg-[#0f2026] border border-[#1d3941] flex items-center justify-between gap-2"
            >
              <button
                type="button"
                onClick={() => setActiveSlotId(slot.id)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-teal-100">{slot.name}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded ${
                      running
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-700/60 text-slate-400'
                    }`}
                  >
                    {running ? t.statusRunning : t.statusStopped}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-1">
                  {slot.profileExists ? t.profileSaved : t.profileEmpty} · Cookie: {slot.proxyCookieCount ?? 0}
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!poolOnline || busy}
                  onClick={() => void handleToggleSlot(slot.id, running)}
                  className={`p-2 rounded-lg border text-xs disabled:opacity-40 ${
                    running
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                      : 'bg-teal-500/20 text-teal-200 border-teal-500/40'
                  }`}
                  title={running ? t.stopInstance : t.startInstance}
                >
                  {running ? <IcStop size={12} /> : <IcPlay size={12} />}
                </button>
                <button
                  type="button"
                  disabled={!poolOnline || busy}
                  onClick={() => void handleClearProfile(slot.id)}
                  className="p-2 rounded-lg bg-[#162d34] text-slate-300 border border-[#244750] disabled:opacity-40"
                  title={t.clearProfile}
                >
                  <IcTrash size={12} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Render Mode */}
      <div>
        <div className="text-xs font-semibold text-teal-200 mb-2">{t.renderModeTitle}</div>
        <div className="grid grid-cols-2 gap-2">
          {RENDER_MODE_OPTIONS.map((opt) => {
            const active = preferredRenderMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => setPreferredRenderMode(opt.mode)}
                className={`p-2.5 rounded-xl border text-left ${
                  active
                    ? 'bg-teal-500/20 border-teal-400/60 text-teal-100'
                    : 'bg-[#0f2026] border-[#1d3941] text-slate-400'
                }`}
              >
                <div className="text-xs font-semibold">{opt.label}</div>
                <div className="text-[10px] opacity-75 mt-0.5 leading-snug">{opt.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Refresh Rate (Scheme A) */}
      <div>
        <div className="text-xs font-semibold text-teal-200 mb-2">{t.refreshRateTitle}</div>
        <div className="grid grid-cols-4 gap-1.5">
          {REFRESH_INTERVAL_OPTIONS.map((opt) => {
            const active = refreshIntervalMs === opt.ms;
            return (
              <button
                key={opt.ms}
                type="button"
                onClick={() => setRefreshIntervalMs(opt.ms)}
                className={`py-2 rounded-lg border text-xs font-medium ${
                  active
                    ? 'bg-teal-500/20 border-teal-400/60 text-teal-200'
                    : 'bg-[#0f2026] border-[#1d3941] text-slate-400'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
