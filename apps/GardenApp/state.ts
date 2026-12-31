import { createAppStoreWithActions } from '../../os/createAppStore';
import type { GameRenderMode } from './types';

interface GardenAppState {
  activeSlotId: string;
  preferredRenderMode: GameRenderMode;
  refreshIntervalMs: number;
}

interface GardenAppActions {
  setActiveSlotId: (slotId: string) => void;
  setPreferredRenderMode: (mode: GameRenderMode) => void;
  setRefreshIntervalMs: (ms: number) => void;
}

const initialState: GardenAppState = {
  activeSlotId: 'slot-1',
  preferredRenderMode: 'lyra',
  refreshIntervalMs: 2000,
};

export const useGardenStore = createAppStoreWithActions<GardenAppState, GardenAppActions>(
  'garden',
  initialState,
  (set) => ({
    setActiveSlotId: (slotId: string) => set({ activeSlotId: slotId }),
    setPreferredRenderMode: (mode: GameRenderMode) => set({ preferredRenderMode: mode }),
    setRefreshIntervalMs: (ms: number) => set({ refreshIntervalMs: ms }),
  }),
);
