import React, { useState } from 'react';
import { useAppStrings } from '../../../os/useAppStrings';
import { strings } from '../res/strings';
import { stringsEn } from '../res/strings.en';
import { IcCheck, IcAlert } from '../res/icons';
import { useGardenPool } from '../context/GardenPoolContext';
import { useGardenStore } from '../state';
import { GARDEN_COMMANDS } from '../constants';
import { gardenApi } from '../api';
import type { GardenCommandName, GardenCommandResult } from '../types';

export const TasksPage: React.FC = () => {
  const t = useAppStrings(strings, stringsEn);
  const { activeSlot, poolOnline, refreshSlots, proxyStates, dispatchProxyCommand } = useGardenPool();
  const activeSlotId = useGardenStore((s) => s.activeSlotId);
  const engineMode = useGardenStore((s) => s.engineMode);

  const [runningCmd, setRunningCmd] = useState<GardenCommandName | null>(null);
  const [lastResult, setLastResult] = useState<GardenCommandResult | null>(null);

  const isProxyMode = engineMode === 'proxy';
  const isReady = isProxyMode
    ? Boolean(proxyStates[activeSlotId]?.loaded)
    : activeSlot?.status === 'running';

  const handleDispatch = async (command: GardenCommandName) => {
    if (!isReady || runningCmd) return;
    setRunningCmd(command);
    setLastResult(null);
    try {
      const result = isProxyMode
        ? await dispatchProxyCommand(activeSlotId, command)
        : await gardenApi.sendCommand(activeSlotId, command);
      setLastResult(result);
      void refreshSlots();
    } catch (err) {
      setLastResult({
        ok: false,
        command,
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunningCmd(null);
    }
  };

  const groups: { key: 'daily' | 'orderSpeed' | 'guildPet' | 'helper'; title: string }[] = [
    { key: 'daily', title: t.groupDaily },
    { key: 'orderSpeed', title: t.groupOrderSpeed },
    { key: 'guildPet', title: t.groupGuildPet },
    { key: 'helper', title: t.groupHelper },
  ];

  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto bg-[#0a161a] text-[#e2f5f2] px-3.5 py-3"
      data-scroll-container="tasks.list"
      data-scroll-direction="vertical"
    >
      <div className="mb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold text-teal-200">
            {t.tasksTitle} · {activeSlot?.name ?? activeSlotId}
          </div>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-300 border border-teal-500/30 shrink-0">
            {isProxyMode ? t.engineProxy : t.enginePool}
          </span>
        </div>
        <div className="text-[11px] text-slate-400 mt-0.5">{t.tasksSubtitle}</div>
      </div>

      {(!poolOnline || !isReady) && (
        <div className="mb-3 px-3 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
          {!poolOnline ? t.poolOfflineHint : t.tasksSlotRequired}
        </div>
      )}

      {lastResult && (
        <div
          className={`mb-3 px-3 py-2 rounded-xl border text-xs flex items-start gap-2 ${
            lastResult.ok
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
              : 'bg-rose-500/15 border-rose-500/30 text-rose-200'
          }`}
        >
          {lastResult.ok ? (
            <IcCheck size={14} className="shrink-0 mt-0.5 text-emerald-300" />
          ) : (
            <IcAlert size={14} className="shrink-0 mt-0.5 text-rose-300" />
          )}
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{lastResult.command}</div>
            <div className="text-[11px] opacity-90 break-words mt-0.5">{lastResult.detail}</div>
          </div>
        </div>
      )}

      <div className="space-y-4 pb-4">
        {groups.map((grp) => {
          const items = GARDEN_COMMANDS.filter((c) => c.group === grp.key);
          return (
            <div key={grp.key}>
              <div className="text-[11px] font-medium text-slate-400 mb-2">{grp.title}</div>
              <div className="grid grid-cols-2 gap-2">
                {items.map((item) => {
                  const busy = runningCmd === item.command;
                  return (
                    <button
                      key={item.command}
                      type="button"
                      disabled={!isReady || runningCmd !== null}
                      onClick={() => void handleDispatch(item.command)}
                      className={`px-3 py-2.5 rounded-xl border text-left transition-all active:scale-95 disabled:opacity-40 ${item.accent}`}
                    >
                      <div className="text-xs font-semibold">{busy ? '执行中...' : item.label}</div>
                      <div className="text-[10px] opacity-70 font-mono mt-0.5">{item.command}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
