export type GameRenderMode = 'auto' | 'lyra' | 'paladinx' | 'pc-runtime';
export type GardenEngineMode = 'pool' | 'proxy';
export type GardenDeviceMode = 'phone' | 'ipad' | 'ipad-landscape';

export type SlotStatus = 'stopped' | 'starting' | 'running' | 'error';
export type BridgeState = 'idle' | 'waiting' | 'connected';

export type GardenCommandName =
  | 'HARVEST_ALL'
  | 'WATER_ALL'
  | 'PLANT_ALL'
  | 'CLAIM_WATERWHEEL'
  | 'SPEED_UP'
  | 'VIDEO_SPEED_UP'
  | 'DISMISS_POPUPS'
  | 'AUTO_ENTER_GAME'
  | 'SUBMIT_ORDERS'
  | 'TEAM_ORDER'
  | 'GUILD_HARVEST'
  | 'GUILD_BUILD'
  | 'PET_ACTIVITY'
  | 'CLAIM_FREE_WATER'
  | 'DAILY_SIGN';

export interface GardenResourceSnapshot {
  coins: number | null;
  flowerCoin: number | null;
  waterDrops: number | null;
  seeds: number | null;
  speedCards: number | null;
  emptyLands: number | null;
  totalLands: number | null;
  ripeLands?: number | null;
  growingLands?: number | null;
  waterwheelLeft?: number | null;
  freeWaterReadyCount?: number | null;
  frameUrl: string;
  inGame: boolean;
  disconnected: boolean;
  atIndexEnter: boolean;
  bridgeReady: boolean;
  sampledAt: number;
}

export interface GardenSlotSummary {
  id: string;
  name: string;
  status: SlotStatus;
  lastError: string | null;
  renderType: GameRenderMode;
  currentUrl: string;
  pageTitle: string;
  startedAt: number | null;
  bridgeState: BridgeState;
  bridgeDetail: string;
  snapshot: GardenResourceSnapshot | null;
  profileExists: boolean;
  proxyCookieCount?: number;
  logCount: number;
  viewport: { width: number; height: number };
}

export interface GardenLogEntry {
  id: string;
  ts: number;
  time: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

export interface GardenCommandResult {
  ok: boolean;
  command: string;
  requestId?: string;
  detail: string;
  data?: unknown;
}

export interface GardenPoolHealth {
  ok: boolean;
  chromePath: string;
  chromeExists: boolean;
  bridgeLoaded: boolean;
  bridgeError: string | null;
  extensionExists: boolean;
  proxyEnabled?: boolean;
  defaultGameUrl: string;
  defaultHomeUrl: string;
}
