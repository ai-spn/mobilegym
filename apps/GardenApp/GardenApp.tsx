import React, { useCallback } from 'react';
import { MemoryRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAppNavigationHandler } from '../../os/hooks/useAppNavigationHandler';
import { useAppStrings } from '../../os/useAppStrings';
import { strings } from './res/strings';
import { stringsEn } from './res/strings.en';
import { IcGame, IcTasks, IcLogs, IcSettings } from './res/icons';
import { useGardenGestures } from './hooks/useGardenGestures';
import { GardenPoolProvider } from './context/GardenPoolContext';
import { GamePage } from './pages/GamePage';
import { TasksPage } from './pages/TasksPage';
import { LogsPage } from './pages/LogsPage';
import { SettingsPage } from './pages/SettingsPage';

const GardenShell: React.FC = () => {
  const t = useAppStrings(strings, stringsEn);
  const location = useLocation();
  const { bindTap, go } = useGardenGestures();

  const handleBack = useCallback((): boolean => {
    if (location.pathname !== '/') {
      go('tab.game');
      return true;
    }
    return false;
  }, [go, location.pathname]);

  useAppNavigationHandler('garden', { onBack: handleBack });

  const path = location.pathname;

  return (
    <div
      className="w-full h-full flex flex-col pt-10 bg-[#0a161a] text-[#e2f5f2] overflow-hidden"
      data-status-bar-foreground="light"
      data-navigation-bar-foreground="light"
    >
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
        <div className={`flex-1 min-h-0 flex flex-col overflow-hidden ${path === '/' ? '' : 'hidden'}`}>
          <GamePage />
        </div>
        {path !== '/' && (
          <Routes>
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/logs" element={<LogsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        )}
      </div>

      {/* Bottom TabBar */}
      <nav
        data-hide-on-keyboard
        className="h-14 pb-2 px-2 bg-[#0d1b20] border-t border-[#1b363e] grid grid-cols-4 shrink-0"
      >
        <button
          type="button"
          {...bindTap('tab.game')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            path === '/' ? 'text-teal-300' : 'text-slate-400'
          }`}
        >
          <IcGame size={18} />
          <span>{t.tabGame}</span>
        </button>
        <button
          type="button"
          {...bindTap('tab.tasks')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            path === '/tasks' ? 'text-teal-300' : 'text-slate-400'
          }`}
        >
          <IcTasks size={18} />
          <span>{t.tabTasks}</span>
        </button>
        <button
          type="button"
          {...bindTap('tab.logs')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            path === '/logs' ? 'text-teal-300' : 'text-slate-400'
          }`}
        >
          <IcLogs size={18} />
          <span>{t.tabLogs}</span>
        </button>
        <button
          type="button"
          {...bindTap('tab.settings')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
            path === '/settings' ? 'text-teal-300' : 'text-slate-400'
          }`}
        >
          <IcSettings size={18} />
          <span>{t.tabSettings}</span>
        </button>
      </nav>
    </div>
  );
};

const GardenApp: React.FC = () => {
  return (
    <GardenPoolProvider>
      <MemoryRouter>
        <GardenShell />
      </MemoryRouter>
    </GardenPoolProvider>
  );
};

export default GardenApp;
