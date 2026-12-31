import type { GameRenderMode, GardenCommandName } from './types';

export const DEFAULT_GAME_URL = 'https://www.wanyiwan.top/game/xjskp';
export const DEFAULT_HOME_URL = 'https://www.wanyiwan.top/';

export const RENDER_MODE_OPTIONS: {
  mode: GameRenderMode;
  label: string;
  desc: string;
}[] = [
  { mode: 'lyra', label: 'Lyra 兼容', desc: '插件主力适配的 V2 容器（推荐）' },
  { mode: 'paladinx', label: '经典轻量', desc: 'PaladinX 子框架，内存占用最低' },
  { mode: 'auto', label: '站点默认', desc: '不附加 renderType 参数' },
  { mode: 'pc-runtime', label: 'V3 原生', desc: '显式指定 pc-runtime' },
];

export const REFRESH_INTERVAL_OPTIONS: { ms: number; label: string }[] = [
  { ms: 0, label: '手动' },
  { ms: 1000, label: '1 秒' },
  { ms: 2000, label: '2 秒' },
  { ms: 4000, label: '4 秒' },
];

export interface CommandItemDef {
  command: GardenCommandName;
  label: string;
  group: 'daily' | 'orderSpeed' | 'guildPet' | 'helper';
  accent: string;
}

export const GARDEN_COMMANDS: CommandItemDef[] = [
  { command: 'HARVEST_ALL', label: '一键收花', group: 'daily', accent: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  { command: 'WATER_ALL', label: '一键浇水', group: 'daily', accent: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
  { command: 'PLANT_ALL', label: '一键种花', group: 'daily', accent: 'bg-teal-500/20 text-teal-300 border-teal-500/30' },
  { command: 'CLAIM_WATERWHEEL', label: '领取水车', group: 'daily', accent: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' },
  { command: 'CLAIM_FREE_WATER', label: '领免费水滴', group: 'daily', accent: 'bg-blue-500/20 text-blue-300 border-blue-500/30' },
  { command: 'DAILY_SIGN', label: '每日签到', group: 'daily', accent: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },

  { command: 'SPEED_UP', label: '加速卡加速', group: 'orderSpeed', accent: 'bg-violet-500/20 text-violet-300 border-violet-500/30' },
  { command: 'VIDEO_SPEED_UP', label: '视频加速', group: 'orderSpeed', accent: 'bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30' },
  { command: 'SUBMIT_ORDERS', label: '提交订单', group: 'orderSpeed', accent: 'bg-orange-500/20 text-orange-300 border-orange-500/30' },
  { command: 'TEAM_ORDER', label: '组队订单', group: 'orderSpeed', accent: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },

  { command: 'GUILD_HARVEST', label: '公会收花', group: 'guildPet', accent: 'bg-lime-500/20 text-lime-300 border-lime-500/30' },
  { command: 'GUILD_BUILD', label: '公会建设', group: 'guildPet', accent: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  { command: 'PET_ACTIVITY', label: '宠物活动', group: 'guildPet', accent: 'bg-pink-500/20 text-pink-300 border-pink-500/30' },

  { command: 'AUTO_ENTER_GAME', label: '自动进服', group: 'helper', accent: 'bg-teal-500/20 text-teal-200 border-teal-400/30' },
  { command: 'DISMISS_POPUPS', label: '关闭弹窗', group: 'helper', accent: 'bg-slate-500/20 text-slate-200 border-slate-400/30' },
];
