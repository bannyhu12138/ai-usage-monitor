import { useLayoutEffect } from 'react';
import type { ThemePalette } from '@/stores/settingsStore';

export const useGlassTheme = (theme: ThemePalette) => {
  useLayoutEffect(() => {
    document.documentElement.dataset.palette = theme;
    document.documentElement.dataset.theme = theme === 'trading-view-light' ? 'light' : 'dark';
  }, [theme]);
};
