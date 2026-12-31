import React, { useCallback, useEffect, useState } from 'react';
import { useAppStrings } from '../../../os/useAppStrings';
import { strings } from '../res/strings';
import { stringsEn } from '../res/strings.en';
import { IcRefresh } from '../res/icons';
import { useGardenPool } from '../context/GardenPoolContext';
import { useGardenStore } from '../state';
import { gardenApi } from '../api';
import type { GardenLogEntry } from '../types';

export const LogsPage: React.FC = () => {
  const t = useAppStrings(strings, stringsEn);
  const { activeSlot, poolOnline, proxyStates } = useGardenPool();
  const activeSlotId = useGardenStore((s) => s.activeSlotId);
  const engineMode = useGardenStore((s) => s.engineMode);
  const [poolLogs, setPoolLogs] = useState<GardenLogEntry[]>([]);

  const isProxyMode = engineMode === 'proxy';

  const fetchLogs = useCallback(async () => {
    if (!poolOnline || isProxyMode) return;
    try {
      const list = await gardenApi.getLogs(activeSlotId);
      setPoolLogs(list);
    } catch {}
  }, [activeSlotId, poolOnline, isProxyMode]);

  useEffect(() => {
    if (isProxyMode) return;
    void fetchLogs();
    const id = window.setInterval(() => void fetchLogs(), 2500);
    return () => window.clearInterval(id);
  }, [fetchLogs, isProxyMode]);

  const logs = isProxyMode ? (proxyStates[activeSlotId]?.logs ?? []) : poolLogs;
  const detail = isProxyMode
    ? proxyStates[activeSlotId]?.bridgeDetail ?? '--'
    : activeSlot?.bridgeDetail ?? '--';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0a161a] text-[#e2f5f2]">
      <div className="px-3.5 py-2.5 bg-[#0f1f24] border-b border-[#1e3a42] flex items-center justify-between shrink-0">
        <div>
          <div className="text-sm font-semibold text-teal-200">
            {t.logsTitle} · {activeSlot?.name ?? activeSlotId}
          </div>
          <div className="text-[10px] text-slate-400">
            {isProxyMode ? t.engineProxy : t.enginePool} · {detail}
          </div>
        </div>
        {!isProxyMode && (
          <button
            type="button"
            onClick={() => void fetchLogs()}
            className="p-1.5 rounded-lg bg-[#162d34] text-teal-200 border border-[#244750] active:scale-95"
          >
            <IcRefresh size={13} />
          </button>
        )}
      </div>

      <div
        className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-1.5 font-mono text-[11px]"
        data-scroll-container="logs.list"
        data-scroll-direction="vertical"
      >
        {logs.length === 0 ? (
          <div className="text-center text-slate-500 py-10">{t.logsEmpty}</div>
        ) : (
          logs.map((entry) => {
            const levelColor =
              entry.level === 'error'
                ? 'text-rose-300 border-rose-500/30 bg-rose-500/10'
                : entry.level === 'warn'
                  ? 'text-amber-300 border-amber-500/30 bg-amber-500/10'
                  : 'text-teal-200 border-[#1b363e] bg-[#0f2026]';
            return (
              <div key={entry.id} className={`px-2.5 py-1.5 rounded-lg border ${levelColor}`}>
                <div className="text-[9px] opacity-60">{entry.time.slice(11, 19)}</div>
                <div className="break-all leading-snug mt-0.5">{entry.message}</div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
