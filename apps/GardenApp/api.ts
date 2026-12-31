import { realNow } from '../../os/TimeService';
import type {
  GameRenderMode,
  GardenCommandName,
  GardenCommandResult,
  GardenLogEntry,
  GardenPoolHealth,
  GardenSlotSummary,
} from './types';

const API_BASE = '/api/garden';

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`);
  }
  if (!res.ok) {
    const errMsg = (data as { error?: string } | null)?.error || `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const gardenApi = {
  getHealth(): Promise<GardenPoolHealth> {
    return requestJson<GardenPoolHealth>('/health');
  },

  async getSlots(): Promise<GardenSlotSummary[]> {
    const data = await requestJson<{ ok: boolean; slots: GardenSlotSummary[] }>('/slots');
    return data.slots;
  },

  async startSlot(
    slotId: string,
    options?: {
      url?: string;
      renderType?: GameRenderMode;
      viewportPreset?: 'phone' | 'ipad' | 'ipad-landscape';
      loadExtension?: boolean;
    },
  ): Promise<GardenSlotSummary> {
    const data = await requestJson<{ ok: boolean; slot: GardenSlotSummary }>(
      `/slots/${encodeURIComponent(slotId)}/start`,
      { method: 'POST', body: JSON.stringify(options ?? {}) },
    );
    return data.slot;
  },

  async setViewport(
    slotId: string,
    preset: 'phone' | 'ipad' | 'ipad-landscape',
  ): Promise<GardenSlotSummary> {
    const data = await requestJson<{ ok: boolean; slot: GardenSlotSummary }>(
      `/slots/${encodeURIComponent(slotId)}/viewport`,
      { method: 'POST', body: JSON.stringify({ preset }) },
    );
    return data.slot;
  },

  async stopSlot(slotId: string): Promise<GardenSlotSummary> {
    const data = await requestJson<{ ok: boolean; slot: GardenSlotSummary }>(
      `/slots/${encodeURIComponent(slotId)}/stop`,
      { method: 'POST', body: '{}' },
    );
    return data.slot;
  },

  async navigateSlot(
    slotId: string,
    url: string,
    renderType?: GameRenderMode,
  ): Promise<GardenSlotSummary> {
    const data = await requestJson<{ ok: boolean; slot: GardenSlotSummary }>(
      `/slots/${encodeURIComponent(slotId)}/navigate`,
      { method: 'POST', body: JSON.stringify({ url, renderType }) },
    );
    return data.slot;
  },

  async sendInput(
    slotId: string,
    payload:
      | { type: 'click'; x: number; y: number }
      | { type: 'drag'; fromX: number; fromY: number; toX: number; toY: number; steps?: number }
      | { type: 'wheel'; deltaX?: number; deltaY: number }
      | { type: 'type'; text: string }
      | { type: 'key'; key: string }
      | { type: 'reload' }
      | { type: 'back' },
  ): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>(`/slots/${encodeURIComponent(slotId)}/input`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async sendCommand(
    slotId: string,
    command: GardenCommandName,
    params?: Record<string, unknown>,
  ): Promise<GardenCommandResult> {
    return requestJson<GardenCommandResult>(`/slots/${encodeURIComponent(slotId)}/command`, {
      method: 'POST',
      body: JSON.stringify({ command, params: params ?? {} }),
    });
  },

  async getLogs(slotId: string): Promise<GardenLogEntry[]> {
    const data = await requestJson<{ ok: boolean; logs: GardenLogEntry[] }>(
      `/slots/${encodeURIComponent(slotId)}/logs`,
    );
    return data.logs;
  },

  async clearProfile(slotId: string): Promise<GardenSlotSummary> {
    const data = await requestJson<{ ok: boolean; slot: GardenSlotSummary }>(
      `/slots/${encodeURIComponent(slotId)}/clear-profile`,
      { method: 'POST', body: '{}' },
    );
    return data.slot;
  },

  async getCommandScript(
    command: GardenCommandName,
    params?: Record<string, unknown>,
  ): Promise<{ ok: boolean; requestId: string; code: string }> {
    return requestJson<{ ok: boolean; requestId: string; code: string }>('/bridge-script/command', {
      method: 'POST',
      body: JSON.stringify({ command, params: params ?? {} }),
    });
  },

  buildProxyUrl(slotId: string, subPath: '/game/xjskp' | '/' = '/game/xjskp', renderType?: GameRenderMode): string {
    const base = `/garden-proxy/${encodeURIComponent(slotId)}${subPath}`;
    if (subPath === '/game/xjskp' && renderType && renderType !== 'auto') {
      return `${base}?renderType=${encodeURIComponent(renderType)}`;
    }
    return base;
  },

  getScreenUrl(slotId: string, quality = 68): string {
    return `${API_BASE}/slots/${encodeURIComponent(slotId)}/screen?quality=${quality}&t=${realNow()}`;
  },
};
