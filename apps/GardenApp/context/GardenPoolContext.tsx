import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { realNow, getISOString } from '../../../os/TimeService';
import { gardenApi } from '../api';
import { useGardenStore } from '../state';
import type {
  BridgeState,
  GardenCommandName,
  GardenCommandResult,
  GardenLogEntry,
  GardenPoolHealth,
  GardenResourceSnapshot,
  GardenSlotSummary,
} from '../types';

export interface ProxySlotRuntime {
  loaded: boolean;
  url: string;
  bridgeState: BridgeState;
  bridgeDetail: string;
  snapshot: GardenResourceSnapshot | null;
  logs: GardenLogEntry[];
}

interface GardenPoolContextValue {
  poolOnline: boolean;
  health: GardenPoolHealth | null;
  slots: GardenSlotSummary[];
  activeSlot: GardenSlotSummary | null;
  busySlotId: string | null;
  lastError: string | null;
  refreshSlots: () => Promise<void>;
  setBusySlotId: (id: string | null) => void;
  setLastError: (err: string | null) => void;
  // Scheme B (same-origin reverse proxy iframe) runtime
  proxyStates: Record<string, ProxySlotRuntime>;
  openProxySlot: (slotId: string, url: string) => void;
  closeProxySlot: (slotId: string) => void;
  registerProxyIframe: (slotId: string, el: HTMLIFrameElement | null) => void;
  dispatchProxyCommand: (
    slotId: string,
    command: GardenCommandName,
    params?: Record<string, unknown>,
  ) => Promise<GardenCommandResult>;
}

const GardenPoolContext = createContext<GardenPoolContextValue | null>(null);

const MAX_PROXY_LOGS = 120;

export const GardenPoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const activeSlotId = useGardenStore((s) => s.activeSlotId);
  const [poolOnline, setPoolOnline] = useState(false);
  const [health, setHealth] = useState<GardenPoolHealth | null>(null);
  const [slots, setSlots] = useState<GardenSlotSummary[]>([]);
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

  const [proxyStates, setProxyStates] = useState<Record<string, ProxySlotRuntime>>({});
  const iframeMapRef = useRef<Record<string, HTMLIFrameElement | null>>({});
  const pendingProxyCmdsRef = useRef<
    Map<string, { resolve: (r: GardenCommandResult) => void; timer: number }>
  >(new Map());

  const appendProxyLog = useCallback(
    (slotId: string, level: 'info' | 'warn' | 'error', message: string) => {
      const entry: GardenLogEntry = {
        id: `p-${realNow()}-${Math.random().toString(36).slice(2, 6)}`,
        ts: realNow(),
        time: getISOString(),
        level,
        message,
      };
      setProxyStates((prev) => {
        const cur = prev[slotId] ?? {
          loaded: false,
          url: '',
          bridgeState: 'idle' as BridgeState,
          bridgeDetail: '未加载',
          snapshot: null,
          logs: [],
        };
        const nextLogs = [entry, ...cur.logs].slice(0, MAX_PROXY_LOGS);
        return { ...prev, [slotId]: { ...cur, logs: nextLogs } };
      });
    },
    [],
  );

  // Listen for bridge messages relayed from Scheme B same-origin iframes
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data;
      if (!data || data.source !== 'garden-proxy-relay' || !data.slotId || !data.raw) return;
      const slotId = String(data.slotId);
      let msg: Record<string, unknown> | null = null;
      try {
        msg = typeof data.raw === 'string' ? JSON.parse(data.raw) : data.raw;
      } catch {
        return;
      }
      if (!msg || msg.source !== 'garden-app-bridge') return;

      if (msg.type === 'BRIDGE_SNAPSHOT' && msg.data) {
        const snap = msg.data as GardenResourceSnapshot;
        setProxyStates((prev) => {
          const cur = prev[slotId] ?? {
            loaded: true,
            url: '',
            bridgeState: 'waiting' as BridgeState,
            bridgeDetail: '等待进服',
            snapshot: null,
            logs: [],
          };
          return {
            ...prev,
            [slotId]: {
              ...cur,
              snapshot: snap,
              bridgeState: snap.inGame ? 'connected' : 'waiting',
              bridgeDetail: snap.inGame
                ? '代理已进服'
                : snap.atIndexEnter
                  ? '登录/进服页'
                  : '代理页面已就绪',
            },
          };
        });
      } else if (msg.type === 'BRIDGE_STATUS') {
        const inGame = Boolean(msg.inGame);
        const ready = Boolean(msg.bridgeReady);
        const detail = typeof msg.detail === 'string' && msg.detail ? msg.detail : inGame ? '已连接' : '等待游戏就绪';
        setProxyStates((prev) => {
          const cur = prev[slotId] ?? {
            loaded: true,
            url: '',
            bridgeState: 'waiting' as BridgeState,
            bridgeDetail: detail,
            snapshot: null,
            logs: [],
          };
          return {
            ...prev,
            [slotId]: {
              ...cur,
              bridgeState: inGame ? 'connected' : ready ? 'waiting' : 'idle',
              bridgeDetail: detail,
            },
          };
        });
      } else if (msg.type === 'BRIDGE_LOG') {
        const lvl = msg.level === 'error' || msg.level === 'warn' ? msg.level : 'info';
        appendProxyLog(slotId, lvl, `[ProxyBridge] ${String(msg.message ?? '')}`);
      } else if (msg.type === 'BRIDGE_CMD_RESULT') {
        const reqId = typeof msg.requestId === 'string' ? msg.requestId : '';
        const ok = Boolean(msg.ok);
        const command = String(msg.command ?? '');
        const detail = String(msg.detail ?? '');
        appendProxyLog(slotId, ok ? 'info' : 'warn', `[CMD] ${command}: ${ok ? '成功' : '失败'} - ${detail}`);
        const pending = reqId ? pendingProxyCmdsRef.current.get(reqId) : null;
        if (pending) {
          window.clearTimeout(pending.timer);
          pendingProxyCmdsRef.current.delete(reqId);
          pending.resolve({ ok, command, requestId: reqId, detail, data: msg.data });
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [appendProxyLog]);

  const openProxySlot = useCallback(
    (slotId: string, url: string) => {
      setProxyStates((prev) => {
        const cur = prev[slotId];
        return {
          ...prev,
          [slotId]: {
            loaded: true,
            url,
            bridgeState: cur?.bridgeState ?? 'waiting',
            bridgeDetail: '正在通过同源代理加载...',
            snapshot: cur?.snapshot ?? null,
            logs: cur?.logs ?? [],
          },
        };
      });
      appendProxyLog(slotId, 'info', `[Proxy] 加载同源代理页: ${url}`);
    },
    [appendProxyLog],
  );

  const closeProxySlot = useCallback(
    (slotId: string) => {
      iframeMapRef.current[slotId] = null;
      setProxyStates((prev) => {
        const cur = prev[slotId];
        if (!cur) return prev;
        return {
          ...prev,
          [slotId]: {
            ...cur,
            loaded: false,
            bridgeState: 'idle',
            bridgeDetail: '已关闭',
          },
        };
      });
      appendProxyLog(slotId, 'info', '[Proxy] 已关闭代理页面（独立 Cookie 已保留）');
    },
    [appendProxyLog],
  );

  const registerProxyIframe = useCallback((slotId: string, el: HTMLIFrameElement | null) => {
    iframeMapRef.current[slotId] = el;
  }, []);

  const dispatchProxyCommand = useCallback(
    async (
      slotId: string,
      command: GardenCommandName,
      params?: Record<string, unknown>,
    ): Promise<GardenCommandResult> => {
      const iframe = iframeMapRef.current[slotId];
      if (!iframe || !iframe.contentWindow) {
        return {
          ok: false,
          command,
          detail: '当前槽位未在「游戏」页加载代理页面',
        };
      }

      const { requestId, code } = await gardenApi.getCommandScript(command, params);
      appendProxyLog(slotId, 'info', `[Proxy] 下发指令: ${command}`);

      return new Promise<GardenCommandResult>((resolve) => {
        const timer = window.setTimeout(() => {
          pendingProxyCmdsRef.current.delete(requestId);
          resolve({
            ok: false,
            command,
            requestId,
            detail: '等待代理页面响应超时（请确认已登录并进入游戏）',
          });
        }, 12_000);
        pendingProxyCmdsRef.current.set(requestId, { resolve, timer });
        iframe.contentWindow?.postMessage(
          { source: 'garden-proxy-exec', slotId, code },
          '*',
        );
      });
    },
    [appendProxyLog],
  );

  const refreshSlots = useCallback(async () => {
    try {
      const [h, list] = await Promise.all([gardenApi.getHealth(), gardenApi.getSlots()]);
      setHealth(h);
      setSlots(list);
      setPoolOnline(true);
      setLastError(null);
    } catch (err) {
      setPoolOnline(false);
      setLastError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refreshSlots();
    const timer = window.setInterval(() => {
      void refreshSlots();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [refreshSlots]);

  const activeSlot = slots.find((s) => s.id === activeSlotId) ?? slots[0] ?? null;

  return (
    <GardenPoolContext.Provider
      value={{
        poolOnline,
        health,
        slots,
        activeSlot,
        busySlotId,
        lastError,
        refreshSlots,
        setBusySlotId,
        setLastError,
        proxyStates,
        openProxySlot,
        closeProxySlot,
        registerProxyIframe,
        dispatchProxyCommand,
      }}
    >
      {children}
    </GardenPoolContext.Provider>
  );
};

export function useGardenPool() {
  const ctx = useContext(GardenPoolContext);
  if (!ctx) {
    throw new Error('useGardenPool must be used inside GardenPoolProvider');
  }
  return ctx;
}
