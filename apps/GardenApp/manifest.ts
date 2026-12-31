import { IcLauncher } from './res/icons';
import type { AppManifest } from '@/os/types/manifest';

export const manifest: AppManifest = {
  id: 'garden',
  packageName: 'com.wdhysj.gardening',
  displayName: '花园ING',
  displayNameEn: 'GardenING',
  aliases: ['花园', '花园助手', 'Garden'],
  version: '1.0.0',
  versionCode: 1,
  type: 'plugin',
  icon: IcLauncher,
  iconBackground: 'linear-gradient(135deg, #0d9488 0%, #0f172a 100%)',
  iconForeground: '#5eead4',
  designViewportWidth: 360,
  theme: {
    colors: {
      primary: '#2dd4bf',
      primaryDark: '#0d9488',
      background: '#0a161a',
      surface: '#112228',
      textPrimary: '#e2f5f2',
      textSecondary: '#86a9a6',
      border: '#1e3a42',
      statusBarForeground: 'light',
      navigationBarForeground: 'light',
    },
  },
};
