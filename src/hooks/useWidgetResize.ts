import { useEffect, useRef } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { isTauriRuntime } from '@/utils/runtime';

export const useWidgetResize = (widgetMode: boolean) => {
  const dashboard = useRef(new LogicalSize(820, 720));
  const previous = useRef(false);
  useEffect(() => {
    if (!isTauriRuntime() || previous.current === widgetMode) return;
    previous.current = widgetMode;
    const win = getCurrentWindow();
    (async () => {
      if (widgetMode) {
        dashboard.current = (await win.innerSize()).toLogical(await win.scaleFactor());
        await win.setMinSize(new LogicalSize(500, 370));
        await win.setSize(new LogicalSize(520, 395));
      } else {
        await win.setSize(dashboard.current);
        await win.setMinSize(new LogicalSize(680, 480));
      }
    })().catch(err => console.error('resize failed', err));
  }, [widgetMode]);
};
