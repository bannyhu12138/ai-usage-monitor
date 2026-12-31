import { useEffect, useState } from 'react';
import { Gauge, History, RefreshCw } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import GlassPanel from '@/components/glass/GlassPanel';
import WidgetActivityView from '@/components/layout/WidgetActivityView';
import WidgetGauge from '@/components/meters/WidgetGauge';
import Remaining from '@/components/providers/Remaining';
import { useUsageStore } from '@/stores/usageStore';
import { ModelBreakdownEntry, ProviderId, ProviderStatus, RecentActivityEntry, UsageSnapshot } from '@/types';
import { getProviderAccessState, providerAccessDotClass } from '@/utils/providerAccess';
import { isTauriRuntime } from '@/utils/runtime';
import { ringWindows, remainingPct } from '@/utils/usageWindows';

const meta: Record<ProviderId, { name: string; tint: 'claude' | 'codex' | 'antigravity' }> = {
  claude: { name: 'Claude', tint: 'claude' },
  codex: { name: 'Codex', tint: 'codex' },
  antigravity: { name: 'Antigravity', tint: 'antigravity' },
};

const allProviders: ProviderId[] = ['claude', 'codex', 'antigravity'];



type WidgetModeProps = {
  snapshots: Record<ProviderId, UsageSnapshot | undefined>;
  statuses: Partial<Record<ProviderId, ProviderStatus>>;
  modelBreakdowns: Record<ProviderId, ModelBreakdownEntry[]>;
  recentActivity: Record<ProviderId, RecentActivityEntry[]>;
  /** Enabled providers; disabled ones get no widget card. */
  activeProviders?: ProviderId[];
  onExpand: () => void;
  onRefresh: () => void;
  refreshBusy: boolean;
};

type WidgetScreen = 'usage' | 'activity';

const WidgetMode = ({
  snapshots,
  statuses,
  modelBreakdowns,
  recentActivity,
  activeProviders = allProviders,
  onExpand,
  onRefresh,
  refreshBusy,
}: WidgetModeProps) => {
  const providers = activeProviders;
  const [screen, setScreen] = useState<WidgetScreen>('usage');
  const [activityProvider, setActivityProvider] = useState<ProviderId>(
    providers.includes('codex') ? 'codex' : providers[0] ?? 'codex'
  );
  const authStates = useUsageStore(s => s.authStates);

  useEffect(() => {
    const enabled = providers.includes(activityProvider);
    if (enabled && recentActivity[activityProvider]?.length > 0) return;
    const fallback =
      providers.find((provider) => recentActivity[provider]?.length > 0) ?? (enabled ? undefined : providers[0]);
    if (fallback) {
      setActivityProvider(fallback);
    }
  }, [activityProvider, recentActivity, providers]);

  const openActivity = (provider: ProviderId) => {
    setActivityProvider(provider);
    setScreen('activity');
  };

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div className="nav-bar" data-tauri-drag-region style={{ flexShrink: 0 }}>
        <div className="nav-header" data-tauri-drag-region>
          {/* Left: logo + title + refresh */}
          <div className="nav-header-left" data-tauri-drag-region>
            <img src="/open_token_monitor_icon.png" alt="OTM" className="nav-logo" />
            <span className="nav-title" data-tauri-drag-region>OpenToken Monitor</span>
            <button
              className="nav-action-btn"
              onClick={onRefresh}
              disabled={refreshBusy}
              title="Refresh all (Ctrl+R)"
            >
              <RefreshCw size={11} className={refreshBusy ? 'spin-icon' : ''} />
            </button>
          </div>

          {/* Center: screen toggle pills */}
          <nav className="nav-pill-bar" data-tauri-drag-region>
            <button
              className={`nav-pill ${screen === 'usage' ? 'nav-pill-active' : ''}`}
              onClick={() => setScreen('usage')}
              title="Usage rings"
            >
              <Gauge size={12} />
            </button>
            <button
              className={`nav-pill ${screen === 'activity' ? 'nav-pill-active' : ''}`}
              onClick={() => setScreen('activity')}
              title="Recent conversations"
            >
              <History size={12} />
            </button>
          </nav>

          {/* Right: expand + window controls */}
          <div className="nav-header-right">
            <button
              className="nav-action-btn"
              onClick={onExpand}
              title="Expand to full view"
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                <path d="M1 9L9 1M9 1H3.5M9 1V6.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <div className="nav-traffic-lights">
              <button type="button" aria-label="Minimize" title="Minimize" className="window-btn window-btn-minimize"
                onClick={() => { if (isTauriRuntime()) getCurrentWindow().minimize(); }}
              />
              <button type="button" aria-label="Close" title="Hide to menu bar" className="window-btn window-btn-close"
                onClick={() => { if (isTauriRuntime()) getCurrentWindow().hide(); }}
              />
            </div>
          </div>
        </div>
      </div>

      {screen === 'usage' ? (
        <div className="widget-usage-grid">
          {providers.map((id) => {
            const snapshot = snapshots[id];
            const access = getProviderAccessState(statuses[id], snapshot, authStates[id]);
            const [primary, secondary] = ringWindows(access.health === "active" ? snapshot : undefined);
            const primaryPct = primary ? remainingPct(primary.utilization) : 0;
            const secondaryPct = secondary ? remainingPct(secondary.utilization) : undefined;
            const emptyStateLabel = '—';

            return (
              <GlassPanel
                key={id}
                className="widget-provider-card"
                tint={meta[id].tint}
                onClick={() => openActivity(id)}
                ariaLabel={`${meta[id].name} activity`}
                title={access.detail}
              >
                <div className="widget-provider-header">
                  <div className="widget-provider-title-row">
                    <span className="widget-provider-title">{meta[id].name}</span>
                    <span className={`nav-tab-dot ${providerAccessDotClass(access.health)}`} />
                  </div>
                </div>

                <div className="widget-provider-gauge-wrap">
                  <WidgetGauge provider={id} primaryPct={primaryPct} secondaryPct={secondaryPct} />
                </div>

                <div className="widget-provider-metrics">
                  {snapshot && primary ? (
                    <Remaining windows={snapshot.windows} small />
                  ) : (
                    <span className="widget-provider-empty" title={access.detail}>
                      {emptyStateLabel}
                    </span>
                  )}
                  <div className="widget-provider-status-row">
                    <span
                      className="widget-provider-status-badge"
                      style={{ color: access.color, borderColor: access.color }}
                    >
                      {primary ? '剩余' : access.label}
                    </span>
                  </div>
                </div>
              </GlassPanel>
            );
          })}
        </div>
      ) : (
        <WidgetActivityView
          provider={activityProvider}
          statuses={statuses}
          snapshots={snapshots}
          modelBreakdowns={modelBreakdowns}
          recentActivity={recentActivity}
          onSelectProvider={setActivityProvider}
          providers={providers}
        />
      )}
    </div>
  );
};

export default WidgetMode;
