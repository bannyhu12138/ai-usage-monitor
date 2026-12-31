import { UpdateButton } from '@/components/system/UpdateChecker';
import PeriodSelector from '@/components/overview/PeriodSelector';
import { GitCompareArrows, FolderKanban, Home, Palette, RefreshCw, Settings2 } from 'lucide-react';
import { useMemo } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import ProviderLogo from '@/components/providers/ProviderLogo';
import { PageId, ProviderId } from '@/types';
import { themeOptions, useSettingsStore } from '@/stores/settingsStore';
import { useUsageStore } from '@/stores/usageStore';
import { isProviderConnected, getProviderAccessState, providerAccessDotClass } from '@/utils/providerAccess';
import { isTauriRuntime } from '@/utils/runtime';

type NavBarProps = {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  onRefresh: () => void;
  refreshBusy: boolean;
};

const providers: { id: ProviderId; label: string; tint: string }[] = [
  { id: 'claude', label: 'Claude', tint: 'claude' },
  { id: 'codex', label: 'Codex', tint: 'codex' },
  { id: 'antigravity', label: 'Antigravity', tint: 'antigravity' },
  { id: 'grok', label: 'Grok', tint: 'grok' },
];

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);

function WindowControls() {
  const minimize = (
    <button type="button" aria-label="Minimize" title="Minimize" className="window-btn window-btn-minimize"
      onClick={() => { if (isTauriRuntime()) getCurrentWindow().minimize(); }} />
  );
  return (
    <div className="nav-traffic-lights">
      {!isMac && minimize}
      <button type="button" aria-label="Close" title="Hide to menu bar" className="window-btn window-btn-close"
        onClick={() => { if (isTauriRuntime()) getCurrentWindow().hide(); }} />
      {isMac && minimize}
    </div>
  );
}

const NavBar = ({ activePage, onNavigate, onRefresh, refreshBusy }: NavBarProps) => {
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const nextTheme = themeOptions[(themeOptions.findIndex((option) => option.value === theme) + 1) % themeOptions.length];
  const enabledProviders = useSettingsStore((s) => s.enabledProviders);
  const statuses = useUsageStore((s) => s.statuses);
  const snapshots = useUsageStore((s) => s.snapshots);
  const authStates = useUsageStore((s) => s.authStates);

  const enabledProvidersFiltered = useMemo(
    () => providers.filter(({ id }) => enabledProviders[id] && isProviderConnected(statuses[id], snapshots[id], authStates[id])),
    [enabledProviders, statuses, snapshots, authStates]
  );

  return (
    <div className="nav-bar" data-tauri-drag-region>
      {/* Row 1: brand + actions + window controls */}
      <div className="nav-header" data-tauri-drag-region>
        <div className="nav-header-left" data-tauri-drag-region>
          {isMac && <WindowControls />}
          <img src="/open_token_monitor_icon.png" alt="OTM" className="nav-logo" />
          <span className="nav-title" data-tauri-drag-region>OpenToken Monitor</span>
        </div>

        <div className="nav-header-right">
          <button type="button" className="nav-action-btn" title={`Switch to ${nextTheme.label}`}
            aria-label={`Switch to ${nextTheme.label}`} onClick={() => setTheme(nextTheme.value)}>
            <Palette size={16} />
          </button>
          <UpdateButton compact />
          <button
            className="nav-action-btn"
            onClick={onRefresh}
            disabled={refreshBusy}
            title="Refresh all (Ctrl+R)"
          >
            <RefreshCw size={11} className={refreshBusy ? 'spin-icon' : ''} />
          </button>
          {!isMac && <WindowControls />}
        </div>
      </div>

      {/* Row 2: navigation — left pages | right providers + settings */}
      <nav className="nav-pill-row" data-tauri-drag-region>
        <div className="nav-pill-group nav-pill-group-left">
          <button
            className={`nav-pill ${activePage === 'overview' ? 'nav-pill-active' : ''}`}
            onClick={() => onNavigate('overview')}
            title="Home"
          >
            <Home size={13} />
          </button>
          <button
            className={`nav-pill ${activePage === 'projects' ? 'nav-pill-active' : ''}`}
            onClick={() => onNavigate('projects')}
            title="Projects"
          >
            <FolderKanban size={13} />
          </button>
          {providers.filter(({ id }) => enabledProviders[id]).length >= 2 ? (
            <button
              className={`nav-pill ${activePage === 'comparison' ? 'nav-pill-active' : ''}`}
              onClick={() => onNavigate('comparison')}
              title="Compare sources"
            >
              <GitCompareArrows size={13} />
            </button>
          ) : null}
        </div>

        <PeriodSelector />
        <div className="nav-pill-group nav-pill-group-right">
          {enabledProvidersFiltered.map(({ id, label, tint }) => {
            const access = getProviderAccessState(statuses[id], snapshots[id], authStates[id]);
            const healthClass = providerAccessDotClass(access.health);
            return (
              <button
                key={id}
                className={`nav-pill ${activePage === id ? `nav-pill-active nav-pill-tint-${tint}` : ''}`}
                onClick={() => onNavigate(id)}
                title={`${label}: ${access.detail}`}
              >
                <ProviderLogo provider={id} size={14} />
                <span className={`nav-pill-dot ${healthClass}`} />
              </button>
            );
          })}
          <button
            className={`nav-pill ${activePage === 'settings' ? 'nav-pill-active' : ''}`}
            onClick={() => onNavigate('settings')}
            title="Settings (Ctrl+,)"
          >
            <Settings2 size={13} />
          </button>
        </div>
      </nav>
    </div>
  );
};

export default NavBar;
