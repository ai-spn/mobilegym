import { createAppStoreWithActions } from '../../os/createAppStore';
import type { GameRenderMode, GardenEngineMode } from './types';

interface GardenAppState {
  activeSlotId: string;
  engineMode: GardenEngineMode;
  preferredRenderMode: GameRenderMode;
  refreshIntervalMs: number;
}

interface GardenAppActions {
  setActiveSlotId: (slotId: string) => void;
  setEngineMode: (mode: GardenEngineMode) => void;
  setPreferredRenderMode: (mode: GameRenderMode) => void;
  setRefreshIntervalMs: (ms: number) => void;
}

const initialState: GardenAppState = {
  activeSlotId: 'slot-1',
  engineMode: 'pool',
  preferredRenderMode: 'lyra',
  refreshIntervalMs: 2000,
};

export const useGardenStore = createAppStoreWithActions<GardenAppState, GardenAppActions>(
  'garden',
  initialState,
  (set) => ({
    setActiveSlotId: (slotId: string) => set({ activeSlotId: slotId }),
    setEngineMode: (mode: GardenEngineMode) => set({ engineMode: mode }),
    setPreferredRenderMode: (mode: GameRenderMode) => set({ preferredRenderMode: mode }),
    setRefreshIntervalMs: (ms: number) => set({ refreshIntervalMs: ms }),
  }),
);
