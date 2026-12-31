import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { gardenApi } from '../api';
import { useGardenStore } from '../state';
import type { GardenPoolHealth, GardenSlotSummary } from '../types';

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
}

const GardenPoolContext = createContext<GardenPoolContextValue | null>(null);

export const GardenPoolProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const activeSlotId = useGardenStore((s) => s.activeSlotId);
  const [poolOnline, setPoolOnline] = useState(false);
  const [health, setHealth] = useState<GardenPoolHealth | null>(null);
  const [slots, setSlots] = useState<GardenSlotSummary[]>([]);
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);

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
