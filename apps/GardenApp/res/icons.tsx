import React from 'react';
import {
  Sprout,
  Gamepad2,
  ListChecks,
  ScrollText,
  Settings,
  Play,
  Square,
  RefreshCw,
  Home,
  Send,
  Trash2,
  Droplets,
  Sparkles,
  Zap,
  Gift,
  Users,
  PawPrint,
  XCircle,
  LogIn,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Wifi,
  WifiOff,
} from 'lucide-react';

export const IcLauncher: React.FC<{ size?: number | string; className?: string }> = ({
  size = 28,
  className = '',
}) => <Sprout size={size} className={className} strokeWidth={2.2} />;

export const IcGame = Gamepad2;
export const IcTasks = ListChecks;
export const IcLogs = ScrollText;
export const IcSettings = Settings;
export const IcPlay = Play;
export const IcStop = Square;
export const IcRefresh = RefreshCw;
export const IcHome = Home;
export const IcSend = Send;
export const IcTrash = Trash2;
export const IcWater = Droplets;
export const IcFlower = Sprout;
export const IcSparkles = Sparkles;
export const IcSpeed = Zap;
export const IcGift = Gift;
export const IcGuild = Users;
export const IcPet = PawPrint;
export const IcDismiss = XCircle;
export const IcEnter = LogIn;
export const IcCheck = CheckCircle2;
export const IcAlert = AlertCircle;
export const IcBack = ArrowLeft;
export const IcLeft = ArrowLeft;
export const IcRight = ArrowRight;
export const IcUp = ArrowUp;
export const IcDown = ArrowDown;
export const IcOnline = Wifi;
export const IcOffline = WifiOff;
